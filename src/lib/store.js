import { supabase, authRedirectError } from "./supabase";
import { STATUSES, VOLUNTEER_ACCOUNT_EMAIL } from "./constants";
import { DEFAULT_TEXT_MESSAGE } from "./textMessage";

// ─── Paging ───

const PAGE_SIZE = 1000;

// Supabase caps every PostgREST select at db-max-rows (1000 on hosted) and
// returns the truncated page with NO error and no warning. Filters shrink the
// candidate set but do not lift the cap, so filtering by event_id is not a
// defence: one year's items already exceeds it.
//
// RULE: every .select() that can return more than one row goes through this,
// with no exceptions. "Only where it might exceed 1000" is how the metrics tab
// silently under-reported every total on prod.
//
// makeQuery must return a FRESH builder on each call — a PostgrestFilterBuilder
// is thenable and single-use, so reusing one would re-await a settled promise
// and loop forever.
async function fetchAllPages(makeQuery, key = "id") {
  const all = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    // The key sort is mandatory, not cosmetic: offset paging over an
    // unspecified order lets Postgres return rows in a different order per
    // page, silently skipping some and duplicating others. `key` must be the
    // table's primary key (uuid `id` everywhere except admin_allowlist, keyed
    // by email), which gives a guaranteed total order. Chained .order() calls
    // apply in sequence, so a caller's own sort stays primary and this only
    // breaks ties.
    const { data, error, status } = await makeQuery()
      .order(key, { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    // The HTTP status isn't on the error itself; keep it for messages.
    if (error) throw Object.assign(error, { status });
    all.push(...(data || []));
    // A short page means the end. Reads under PAGE_SIZE cost exactly one
    // request, same as before.
    if (!data || data.length < PAGE_SIZE) return all;
  }
}

// ─── Events ───

export async function fetchEvents() {
  return fetchAllPages(() =>
    supabase.from("events").select("*").order("date", { ascending: false })
  );
}

export async function fetchEventById(id) {
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", id)
    .single();
  if (error) return null;
  return data;
}

export async function fetchOpenEvents() {
  return fetchAllPages(() =>
    supabase
      .from("events")
      .select("*")
      .eq("is_open", true)
      .order("date", { ascending: false })
  );
}

export async function createEvent({
  name,
  date,
  location,
  maxItems = 2,
  collectEmail = true,
  collectPhone = true,
  collectWeight = false,
  textMessageTemplate = DEFAULT_TEXT_MESSAGE,
}) {
  const { data, error } = await supabase
    .from("events")
    .insert({
      name,
      date,
      location,
      // New events start closed; an admin opens check-in when it's time. Set
      // explicitly too, so it holds on a database still on the old default.
      is_open: false,
      max_items: maxItems,
      collect_email: collectEmail,
      collect_phone: collectPhone,
      collect_weight: collectWeight,
      text_message_template: textMessageTemplate,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Generic event writer — takes a column patch so new per-event settings don't
// each need their own function.
export async function updateEvent(id, patch) {
  await updateRow("events", id, patch);
}

export async function toggleEventOpen(id, isOpen) {
  await updateEvent(id, { is_open: isOpen });
}

// ─── Check-in (atomic via RPC) ───

export async function checkinVisitor(eventId, firstName, lastName, email, phone, zipCode, items, waiverVersion, waiverText, waiverHash, newsletterOptIn, textMessageOptIn) {
  const rpcItems = items.map((item, idx) => ({
    item_name: item.name.trim(),
    description: item.description.trim(),
    priority: idx + 1,
  }));

  const { data, error } = await supabase.rpc("checkin_visitor", {
    p_event_id: eventId,
    p_first_name: firstName.trim(),
    p_last_name: lastName.trim(),
    p_email: email?.trim() || null,
    p_items: rpcItems,
    p_phone: phone?.trim() || null,
    p_zip_code: zipCode.trim(),
    p_waiver_version: waiverVersion || null,
    p_waiver_text: waiverText || null,
    p_waiver_hash: waiverHash || null,
    p_newsletter_opt_in: !!newsletterOptIn,
    p_text_message_opt_in: !!textMessageOptIn,
  });

  if (error) throw error;
  return data;
}

// ─── Visitor Groups (for coordinator queue) ───

export async function fetchVisitorGroups(eventId) {
  const [attendees, orders] = await Promise.all([
    fetchAllPages(() =>
      supabase.from("attendees").select("*").eq("event_id", eventId)
    ),
    fetchAllPages(() =>
      supabase
        .from("work_orders")
        .select("*")
        .eq("event_id", eventId)
        .order("priority", { ascending: true })
    ),
  ]);

  // Group by attendee
  const grouped = {};
  orders.forEach((wo) => {
    if (!grouped[wo.attendee_id]) {
      const att = attendees.find((a) => a.id === wo.attendee_id);
      grouped[wo.attendee_id] = { attendee: att, orders: [] };
    }
    grouped[wo.attendee_id].orders.push(wo);
  });

  return Object.values(grouped)
    .map((g) => ({
      ...g,
      latestCreatedAt: Math.max(
        ...g.orders.map((o) => new Date(o.created_at).getTime())
      ),
    }))
    .sort((a, b) => b.latestCreatedAt - a.latestCreatedAt);
}

// ─── Single visitor data ───

export async function fetchVisitorDetail(attendeeId) {
  const [attRes, orders] = await Promise.all([
    supabase.from("attendees").select("*").eq("id", attendeeId).single(),
    fetchAllPages(() =>
      supabase
        .from("work_orders")
        .select("*")
        .eq("attendee_id", attendeeId)
        .order("priority", { ascending: true })
    ),
  ]);

  if (attRes.error) throw attRes.error;

  // The event carries the collect_* settings that decide which fields the
  // visitor detail screen renders. Sequential — event_id comes off the attendee.
  const event = await fetchEventById(attRes.data.event_id);

  return { attendee: attRes.data, orders, event };
}

// ─── Work order by ID (public fixer page) ───

export async function fetchWorkOrderById(id) {
  const { data } = await supabase
    .rpc("get_fixer_work_order", { p_id: id })
    .maybeSingle();
  return data; // null when not found; client_name is pre-abbreviated server-side
}

// ─── Short ticket code → work-order id (public, via RPC) ───
// The ticket QR carries /T/<16 hex digits>, the start of the work order's UUID
// (see ticketLink.js), which the database keeps unique. Returns the full id, or
// null when the code is malformed or matches nothing; the ticket page shows
// "Item Not Found" for both, as it does for a bad /fix/<uuid>.

export async function resolveTicketCode(code) {
  const { data, error } = await supabase.rpc("resolve_ticket_code", { p_code: code });
  if (error) {
    console.error("resolve_ticket_code failed:", error.message);
    return null;
  }
  return data;
}

// ─── Fixer outcome (public, via RPC) ───

export async function submitFixerOutcome(workOrderId, fixerName, outcome, notFixedReason = null, notFixedNote = null) {
  const { error } = await supabase.rpc("submit_fixer_outcome", {
    p_work_order_id: workOrderId,
    p_fixer_name: fixerName.trim(),
    p_outcome: outcome,
    p_not_fixed_reason: notFixedReason || null,
    p_not_fixed_note: notFixedNote?.trim() || null,
  });
  if (error) throw error;
}

// ─── Claim + notify (public, via Edge Function) ───
// A fixer takes the ticket off the board: sets the work order to 'assigned'
// (With Fixer), records the fixer name, and best-effort texts the client via
// Twilio. The Edge Function holds the Twilio secret and reads the phone
// server-side — the browser never sees it. Returns { ok, status, texted, reason }.
// sendText is the fixer's explicit choice between the ticket page's two claim
// buttons. The Edge Function defaults it to true when absent, so the claim
// still texts for any caller that doesn't pass it. When the client can't be
// texted there is only one button, and it passes true: the function's gates
// stop the send and its reason says why, rather than "not_requested".
// The desk uses this too, to claim an item on a fixer's behalf (the visitor
// detail screen's "Assign to Fixer"), so it stays the only writer of
// 'assigned'. The function ignores the portal's session token.
export async function claimAndNotify(workOrderId, fixerName, { sendText = true } = {}) {
  const { data, error } = await supabase.functions.invoke("claim-and-notify", {
    body: {
      work_order_id: workOrderId,
      fixer_name: fixerName.trim(),
      send_text: sendText,
    },
  });
  if (error) throw error;
  return data;
}

// The Events tab's "Send to Mailchimp". The send-to-mailchimp Edge Function
// holds the Mailchimp key, checks the caller is an admin, reads the event's
// opted-in clients server-side, and adds and tags them in Mailchimp. Only
// counts come back, never emails. Returns { ok, tag, ... } — see the function
// for the fields; ok:false carries a reason ("email_off", "not_configured").
// `tag` is the tag the admin confirmed or edited in the popup; the function
// refuses one that fails mailchimpTagProblem() with 400.
// Throws with the function's message on an error status (403 for non-admins).
export async function sendClientsToMailchimp(eventId, tag) {
  const { data, error } = await supabase.functions.invoke("send-to-mailchimp", {
    body: { event_id: eventId, tag },
  });
  if (error) {
    // A non-2xx response arrives as FunctionsHttpError with the Response in
    // context; prefer the function's own message over the generic one.
    const body = await error.context?.json?.().catch(() => null);
    throw new Error(body?.error || error.message);
  }
  return data;
}

// The current status and fixer of one work order. The desk's assign re-reads
// this just before claiming, because claim-and-notify happily overwrites an
// item a fixer claimed by QR a moment ago.
export async function fetchWorkOrderClaim(id) {
  const { data, error } = await supabase
    .from("work_orders")
    .select("id, status, fixer_name")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

// ─── Unclaim (volunteers and admins, via RPC) ───
// The client was summoned but never came to the desk: put the item back on the
// board. Returns it to 'pending_assignment' (Checked-In) and clears the fixer,
// so the next fixer can claim it — and supersedes the prior summons so that
// claim texts the client again.
//
// An RPC rather than updateWorkOrder because the two halves need different
// privileges: a volunteer may update work_orders under RLS, but
// sms_notifications is service-role-write-only. See migration v12.
export async function unclaimWorkOrder(workOrderId) {
  const { error } = await supabase.rpc("unclaim_work_order", {
    p_work_order_id: workOrderId,
  });
  if (error) throw error;
}

// An item added at the desk, with no limit (max_items only limits the public
// check-in form). The RPC assigns the next code and priority. Returns the new work order's id.
export async function addExtraWorkOrder(attendeeId, { itemName, category, description, weightKg = null }) {
  const { data, error } = await supabase.rpc("add_extra_work_order", {
    p_attendee_id: attendeeId,
    p_item_name: itemName.trim(),
    p_category: category,
    p_description: description.trim(),
    p_weight_kg: weightKg,
  });
  if (error) throw error;
  return data;
}

// ─── Updates ───

// RLS doesn't reject an update the session isn't allowed to make: it matches no
// rows and reports success. That is what a lost session looks like (the client
// falls back to the anon key), so an update that changed nothing is an error.
function noRowsError(table) {
  return new Error(`Nothing was saved: no ${table} row was updated.`);
}

async function updateRow(table, id, updates) {
  const { error, count } = await supabase
    .from(table)
    .update(updates, { count: "exact" })
    .eq("id", id);
  if (error) throw error;
  if (count === 0) throw noRowsError(table);
}

export async function updateAttendee(id, updates) {
  await updateRow("attendees", id, updates);
}

export async function updateWorkOrder(id, updates) {
  await updateRow("work_orders", id, updates);
}

// Moves Submitted items to Checked-In as their tickets are sent to the printer.
// Only items still Submitted change, so one canceled on another device while
// the preview was open stays canceled.
//
// Gives up after MARK_PRINTED_SECONDS, because a request on bad Wi-Fi can hang
// for minutes and the preview waits for this one. Aborting it keeps a request
// that hasn't left yet from marking the items later, after the desk was told
// nothing was printed.
const MARK_PRINTED_SECONDS = 10;

export async function markTicketsPrinted(ids) {
  const controller = new AbortController();
  let done = false;
  // Counted in one-second steps: the browser pauses the page while its print
  // dialog is open, and a single timer would fire as the dialog closes, before
  // a reply that had already arrived.
  const timeout = async () => {
    for (let i = 0; i < MARK_PRINTED_SECONDS && !done; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (done) return;
    controller.abort();
    throw new Error("Timed out marking tickets printed.");
  };
  try {
    await Promise.race([writeTicketsPrinted(ids, controller.signal), timeout()]);
  } finally {
    done = true;
  }
}

async function writeTicketsPrinted(ids, signal) {
  const { error, count } = await supabase
    .from("work_orders")
    .update(
      {
        status: "pending_assignment",
        printed_at: new Date().toISOString(),
      },
      { count: "exact" },
    )
    .in("id", ids)
    .eq("status", "pending")
    .abortSignal(signal);
  if (error) throw error;
  if (count !== 0) return;
  // Nothing changed. That's fine if the items moved on elsewhere, but not if
  // this session can no longer see them (see updateRow).
  const visible = await supabase
    .from("work_orders")
    .select("id", { count: "exact", head: true })
    .in("id", ids)
    .abortSignal(signal);
  if (visible.error) throw visible.error;
  if (visible.count === 0) throw noRowsError("work_orders");
}

// ─── Stats ───

// Raw rows for the metrics tab, aggregated client-side by src/lib/metrics.js.
// eventIds: an array of event ids to scope to, or null for every event.
// Deliberately selects no PII (no names, email or phone) — nothing on the
// metrics screens needs it, and this keeps a whole-database read cheap.
export async function fetchMetricsRows(eventIds = null) {
  if (Array.isArray(eventIds) && eventIds.length === 0) {
    return { attendees: [], orders: [] };
  }

  const scope = (q) => (eventIds ? q.in("event_id", eventIds) : q);

  const [attendees, orders] = await Promise.all([
    fetchAllPages(() =>
      scope(
        supabase
          .from("attendees")
          .select(
            "id, event_id, is_volunteer, newsletter_opt_in, zip_code, created_at"
          )
      )
    ),
    fetchAllPages(() =>
      scope(
        supabase
          .from("work_orders")
          .select(
            "id, event_id, attendee_id, status, outcome, cancel_reason, not_fixed_reason, category, fixer_name, weight_kg, created_at, printed_at, completed_at"
          )
      )
    ),
  ]);

  return { attendees, orders };
}

// fetchEventStats was removed here: it pulled every row for one event and
// filtered in JS, and Admin called it once per event. Everything now goes
// through fetchMetricsRows + computeByEvent in a single round trip.

// ─── Export ───

// Raw work-item export for the Metrics tab — one row per work order, no
// aggregates. The only client reference is attendee_id: no name, email, phone
// or zip, and not the visitor's free-text description either.
//
// Fetched fresh rather than reusing the rows already loaded for the metrics:
// fetchMetricsRows deliberately omits code/item_name/priority and runs on every
// page view, so widening it to serve an occasional export would tax every load.
//
// `assigned_at` is exported as "Claimed At": when a fixer claimed the item by
// scanning its ticket, or the desk assigned it to one (both go through
// claim-and-notify); blank if never claimed or unclaimed.
// It comes from supabase-sms-notifications-migration.sql, which must have run
// on an environment before this export works there.
export async function exportWorkOrdersCSV(events, scopeLabel) {
  if (!events?.length) return;
  const byId = new Map(events.map((e) => [e.id, e]));

  // Two queries joined in JS rather than a PostgREST embed — same shape as
  // fetchVisitorGroups, and no embedded selects exist anywhere in this codebase.
  const eventIds = [...byId.keys()];
  const [data, attendeeRows] = await Promise.all([
    fetchAllPages(() =>
      supabase
        .from("work_orders")
        .select(
          "id, event_id, attendee_id, code, item_name, category, priority, status, outcome, cancel_reason, cancel_note, not_fixed_reason, not_fixed_note, fixer_name, weight_kg, created_at, printed_at, assigned_at, completed_at"
        )
        .in("event_id", eventIds)
        .order("created_at", { ascending: true })
    ),
    // Only the two client attributes asked for — still no name, email or phone.
    fetchAllPages(() =>
      supabase
        .from("attendees")
        .select("id, zip_code, is_volunteer")
        .in("event_id", eventIds)
    ),
  ]);

  const attendeeById = new Map(attendeeRows.map((a) => [a.id, a]));

  const esc = (v) => {
    if (v == null) return "";
    const s = String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const labelOf = (key) => STATUSES.find((s) => s.key === key)?.label || key;

  const header = [
    "Event Name", "Event Date", "Event ID", "Work Order ID", "Item ID",
    "Attendee ID", "Zip Code", "Volunteer",
    "Item Name", "Category", "Priority", "Status", "Status Label", "Outcome",
    "Cancel Reason", "Cancel Note", "Not Fixed Reason", "Not Fixed Note", "Fixer", "Weight (kg)",
    "Created At", "Printed At", "Claimed At", "Completed At",
  ].join(",");

  // Event date first so the file groups naturally when opened in a spreadsheet.
  const sorted = [...(data || [])].sort((a, b) => {
    const d = (byId.get(a.event_id)?.date || "").localeCompare(byId.get(b.event_id)?.date || "");
    return d !== 0 ? d : (a.created_at || "").localeCompare(b.created_at || "");
  });

  const rows = sorted.map((w) => {
    const ev = byId.get(w.event_id) || {};
    // A work order whose attendee row is missing degrades to blanks rather
    // than throwing — the item row is still worth exporting.
    const att = attendeeById.get(w.attendee_id);
    return [
      esc(ev.name), esc(ev.date), esc(w.event_id), esc(w.id), esc(w.code),
      esc(w.attendee_id), esc(att?.zip_code),
      att ? (att.is_volunteer ? "Yes" : "No") : "",
      esc(w.item_name), esc(w.category), esc(w.priority),
      esc(w.status), esc(labelOf(w.status)), esc(w.outcome),
      // Notes are free text typed after choosing "Other"; esc() quotes any
      // commas, quotes or line breaks so each stays in its own cell.
      esc(w.cancel_reason), esc(w.cancel_note), esc(w.not_fixed_reason), esc(w.not_fixed_note),
      esc(w.fixer_name), esc(w.weight_kg),
      esc(w.created_at), esc(w.printed_at), esc(w.assigned_at), esc(w.completed_at),
    ].join(",");
  });

  const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeName = (scopeLabel || "events").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
  a.download = `${safeName}-items-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportAttendeesCSV(eventId, eventName) {
  const data = await fetchAllPages(() =>
    supabase
      .from("attendees")
      .select("first_name, last_name, email, phone, zip_code, is_volunteer, newsletter_opt_in, text_message_opt_in, created_at")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
  );

  const esc = (v) => {
    if (v == null) return "";
    const s = String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };

  const header = "First Name,Last Name,Email,Phone,Zip Code,Volunteer,Newsletter,Text Message Consent,Submitted";
  const rows = data.map((a) =>
    [
      esc(a.first_name),
      esc(a.last_name),
      esc(a.email),
      esc(a.phone),
      esc(a.zip_code),
      a.is_volunteer ? "Yes" : "No",
      a.newsletter_opt_in ? "Yes" : "No",
      a.text_message_opt_in ? "Yes" : "No",
      new Date(a.created_at).toLocaleString(),
    ].join(",")
  );

  const csv = [header, ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeName = eventName.replace(/[^a-zA-Z0-9]/g, "-");
  a.download = `${safeName}-attendees-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Realtime ───

export function subscribeToEvent(eventId, onUpdate) {
  const channel = supabase
    .channel(`event-${eventId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "attendees",
        filter: `event_id=eq.${eventId}`,
      },
      () => onUpdate()
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "work_orders",
        filter: `event_id=eq.${eventId}`,
      },
      () => onUpdate()
    )
    .subscribe();

  return () => supabase.removeChannel(channel);
}

// ─── Auth ───

// The shared volunteer password signs in as one fixed Supabase Auth user.
export async function signInVolunteer(password) {
  const { error } = await supabase.auth.signInWithPassword({
    email: VOLUNTEER_ACCOUNT_EMAIL,
    password,
  });
  return !error;
}

// Admins sign in with Google. The allowlist is enforced by Supabase Auth's
// Before User Created hook, not here; a rejection comes back on the redirect
// URL (getAuthRedirectError).
export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${window.location.origin}/admin`,
      // Always show Google's account chooser, so signing back in to /admin
      // is a deliberate choice of account rather than an automatic hop.
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) throw error;
}

// The error message from a rejected sign-in redirect, captured at startup.
export function getAuthRedirectError() {
  return authRedirectError;
}

// Drop the sign-in redirect's error params from the address bar.
export function clearAuthRedirectParams() {
  if (!authRedirectError) return;
  window.history.replaceState(null, "", window.location.pathname);
}

export async function getSession() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session;
}

// The current session's access level:
//   "signed-out" — no session
//   "volunteer"  — the shared volunteer account
//   "admin"      — an app_users row that isn't disabled (with its name)
//   "disabled"   — an app_users row that is disabled
//   "none"       — signed in, but neither (e.g. a login made outside the allowlist)
// RLS enforces the same split; this only drives which screen to show.
export async function getAccess() {
  const session = await getSession();
  if (!session) return { level: "signed-out" };
  const { id, email } = session.user;
  if (email === VOLUNTEER_ACCOUNT_EMAIL) return { level: "volunteer", email };

  const { data, error } = await supabase
    .from("app_users")
    .select("name, disabled")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { level: "none", email };
  return { level: data.disabled ? "disabled" : "admin", id, email, name: data.name };
}

// Ends this device's session only. Supabase's default scope is "global", which
// would end every session of the shared volunteer account, so one laptop logging
// out would sign out all the others at their next token refresh.
export async function signOut() {
  await supabase.auth.signOut({ scope: "local" });
}

// Calls onEnd when the session ends: signOut() here or in another tab, or
// Supabase Auth refusing to refresh it. Without this the app would carry on with
// the anon key. Returns an unsubscribe function. onEnd runs inside the client's
// auth lock, so it must not call Supabase.
export function subscribeToSessionEnd(onEnd) {
  const { data } = supabase.auth.onAuthStateChange((authEvent) => {
    if (authEvent === "SIGNED_OUT") onEnd();
  });
  return () => data.subscription.unsubscribe();
}

// ─── Admin users (admins only; RLS enforces it) ───

// Pending invites: emails that become admins on their first Google sign-in.
export async function fetchAllowlist() {
  return fetchAllPages(
    () =>
      supabase
        .from("admin_allowlist")
        .select("email, invited_by, created_at")
        .order("created_at", { ascending: false }),
    "email",
  );
}

// `email` must already be trimmed and lower-cased (a CHECK enforces it).
export async function addToAllowlist(email) {
  const { error } = await supabase.from("admin_allowlist").insert({ email });
  if (error) throw error;
}

export async function removeFromAllowlist(email) {
  const { error } = await supabase
    .from("admin_allowlist")
    .delete()
    .eq("email", email);
  if (error) throw error;
}

export async function fetchAppUsers() {
  return fetchAllPages(() =>
    supabase
      .from("app_users")
      .select("id, email, name, phone, disabled, created_at, last_login_at"),
  );
}

// Only `name` is directly editable; disabling and deleting go through RPCs
// that refuse to act on yourself.
export async function updateAppUserName(id, name) {
  await updateRow("app_users", id, { name });
}

export async function setUserDisabled(id, value) {
  const { error } = await supabase.rpc("set_user_disabled", {
    target: id,
    value,
  });
  if (error) throw error;
}

// Removes the login itself; coming back needs a new allowlist entry.
export async function deleteAppUser(id) {
  const { error } = await supabase.rpc("delete_app_user", { target: id });
  if (error) throw error;
}
