// send-to-mailchimp — admin-only Edge Function (verify_jwt = true, the default)
//
// The Events tab's "Send to Mailchimp" button. Body: { event_id, tag? }.
// `tag` is the tag the admin confirmed (or edited) in the popup; it must pass
// mailchimpTagProblem() below or the call is refused with 400. Without it, the
// generated tag is used. For one event, this function:
//   1. Checks the caller is an enabled admin (public.is_admin() under their
//      own session), so the volunteer login and strangers get 403.
//   2. Reads the event's clients who ticked the newsletter box
//      (attendees.newsletter_opt_in) and have an email, de-duplicated by
//      lower-case email. When two clients share an email, the first to check
//      in gives the name.
//   3. For each, adds them to the Mailchimp audience as "subscribed" if they're
//      new, or leaves their status alone if they're already there (so someone
//      who unsubscribed stays unsubscribed), sets their first and last name
//      (Mailchimp's FNAME / LNAME fields; a blank name is left alone rather
//      than clearing one already in Mailchimp), and tags them
//      YYYYMMDD_First_Second_Client, from the first two words of the event
//      name.
//
// Sending the same event twice changes nothing: Mailchimp keeps one contact per
// email, and re-adding a tag a contact already has is a no-op.
//
// collect_email is the master switch, as collect_phone is for texting in
// claim-and-notify: when the event doesn't collect email, nothing is sent, even
// if a stale address survives from before the setting was turned off.
//
// Emails never come back to the browser: the response holds counts only.
//
// Required secrets (Supabase → Edge Functions → Secrets):
//   MAILCHIMP_API_KEY      ends in the data center, e.g. "…-us21"
//   MAILCHIMP_AUDIENCE_ID  Audience → Settings → Audience name and defaults
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected
// automatically.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { crypto } from "jsr:@std/crypto@1";
import { encodeHex } from "jsr:@std/encoding@1/hex";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// DUPLICATED FROM src/lib/mailchimpTag.js — keep the two in step. This copy is
// what tags people; the browser's copy only shows the tag before sending.
const MAILCHIMP_TAG_MAX = 100;
const TAG_SUFFIX = "_Client";
function mailchimpClientTag(eventDate: string, eventName: string): string {
  const date = String(eventDate ?? "").slice(0, 10).replace(/-/g, "");
  const name = String(eventName ?? "")
    .replace(/[^A-Za-z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join("_");
  const room = MAILCHIMP_TAG_MAX - date.length - 1 - TAG_SUFFIX.length;
  return `${date}_${name.slice(0, room).replace(/_+$/, "")}${TAG_SUFFIX}`;
}

// DUPLICATED FROM src/lib/mailchimpTag.js (mailchimpTagProblem) — keep the
// two in step. Checked here too so the rule holds whatever calls the function.
function mailchimpTagProblem(tag: unknown): string | null {
  if (tag == null || tag === "") return "Enter a tag.";
  if (typeof tag !== "string" || !/^[A-Za-z0-9_]+$/.test(tag)) {
    return "Use only letters, numbers and underscores (_): no spaces or other characters.";
  }
  if (tag.length > MAILCHIMP_TAG_MAX) {
    return `Keep the tag to ${MAILCHIMP_TAG_MAX} characters or fewer.`;
  }
  return null;
}

// Mailchimp addresses a contact by the MD5 of their lower-case email.
async function subscriberHash(email: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "MD5",
    new TextEncoder().encode(email.toLowerCase()),
  );
  return encodeHex(digest);
}

// Mailchimp allows 10 simultaneous connections per account; stay under it.
const CONCURRENCY = 5;

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const PAGE_SIZE = 1000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let eventId: string | undefined;
  let requestedTag: unknown;
  let tagGiven = false;
  try {
    const body = await req.json();
    eventId = body.event_id;
    tagGiven = Object.prototype.hasOwnProperty.call(body, "tag");
    requestedTag = body.tag;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!eventId) return json({ error: "event_id is required" }, 400);

  // ─── 1. Admins only, checked as the caller ───
  const authHeader = req.headers.get("Authorization") ?? "";
  const asCaller = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: isAdmin, error: adminErr } = await asCaller.rpc("is_admin");
  if (adminErr || isAdmin !== true) {
    return json({ error: "Only an admin can send clients to Mailchimp" }, 403);
  }

  // A tag that was sent must be valid, null and "" included; leaving the
  // field out is what asks for the generated tag.
  if (tagGiven) {
    const problem = mailchimpTagProblem(requestedTag);
    if (problem) return json({ error: problem }, 400);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: event, error: evErr } = await supabase
    .from("events")
    .select("id, name, date, collect_email")
    .eq("id", eventId)
    .maybeSingle();
  if (evErr) return json({ error: "Lookup failed" }, 500);
  if (!event) return json({ error: "Event not found" }, 404);

  const tag = tagGiven
    ? (requestedTag as string)
    : mailchimpClientTag(event.date, event.name);

  // Expected stops answer 200 with ok:false and a reason, so the Events tab
  // can say what happened; errors are for things that went wrong.
  if (event.collect_email === false) {
    return json({ ok: false, reason: "email_off", tag });
  }

  const apiKey = Deno.env.get("MAILCHIMP_API_KEY") ?? "";
  const audienceId = Deno.env.get("MAILCHIMP_AUDIENCE_ID") ?? "";
  const dataCenter = apiKey.includes("-") ? apiKey.split("-").pop() : "";
  if (!apiKey || !audienceId || !dataCenter) {
    return json({ ok: false, reason: "not_configured", tag });
  }

  // ─── 2. The event's opted-in clients, paged past PostgREST's row cap ───
  type OptedIn = {
    email: string | null;
    first_name: string | null;
    last_name: string | null;
  };
  const optedIn: OptedIn[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("attendees")
      .select("id, email, first_name, last_name")
      .eq("event_id", eventId)
      .eq("newsletter_opt_in", true)
      // Check-in order first, so a shared email takes the first client's name;
      // id breaks ties so paging stays stable.
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return json({ error: "Lookup failed" }, 500);
    optedIn.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }

  // email → Mailchimp merge fields (FNAME / LNAME), first client wins.
  const contacts = new Map<string, Record<string, string>>();
  let noEmail = 0;
  for (const a of optedIn) {
    const email = (a.email ?? "").trim().toLowerCase();
    if (!email) {
      noEmail++;
      continue;
    }
    if (contacts.has(email)) continue;
    const fields: Record<string, string> = {};
    const first = (a.first_name ?? "").trim();
    const last = (a.last_name ?? "").trim();
    if (first) fields.FNAME = first;
    if (last) fields.LNAME = last;
    contacts.set(email, fields);
  }
  const emails = new Set(contacts.keys());

  // ─── 3. Add or update each contact, then tag them ───
  const base = `https://${dataCenter}.api.mailchimp.com/3.0/lists/${encodeURIComponent(audienceId)}/members`;
  const headers = {
    Authorization: `Basic ${btoa(`repaircafe:${apiKey}`)}`,
    "Content-Type": "application/json",
  };

  type Result = { ok: true; status: string } | { ok: false; problem: string };

  const results = await mapLimit([...emails], CONCURRENCY, async (email): Promise<Result> => {
    try {
      const hash = await subscriberHash(email);
      const put = await fetch(`${base}/${hash}`, {
        method: "PUT",
        headers,
        // status_if_new only applies to a new contact; an existing contact's
        // status, unsubscribed included, is left as it is.
        // merge_fields overwrite the names Mailchimp holds with the ones
        // given at this check-in; omitted fields are left as they are.
        body: JSON.stringify({
          email_address: email,
          status_if_new: "subscribed",
          merge_fields: contacts.get(email),
        }),
      });
      const member = await put.json().catch(() => ({}));
      // Mailchimp's error "title" (e.g. "Forgotten Email Not Subscribed",
      // "Invalid Resource") names the problem without echoing the address.
      if (!put.ok) return { ok: false, problem: member?.title ?? `HTTP ${put.status}` };

      const tagged = await fetch(`${base}/${hash}/tags`, {
        method: "POST",
        headers,
        body: JSON.stringify({ tags: [{ name: tag, status: "active" }] }),
      });
      if (!tagged.ok) {
        const body = await tagged.json().catch(() => ({}));
        return { ok: false, problem: `Tagging: ${body?.title ?? `HTTP ${tagged.status}`}` };
      }
      return { ok: true, status: String(member?.status ?? "") };
    } catch (e) {
      return { ok: false, problem: String(e) };
    }
  });

  // An authentication failure fails every contact the same way; say so once
  // rather than as N identical failures.
  const problems: Record<string, number> = {};
  let sent = 0;
  let notSubscribed = 0;
  for (const r of results) {
    if (r.ok) {
      sent++;
      if (r.status !== "subscribed") notSubscribed++;
    } else {
      problems[r.problem] = (problems[r.problem] ?? 0) + 1;
    }
  }

  return json({
    ok: true,
    tag,
    opted_in: optedIn.length,
    no_email: noEmail,
    unique_emails: emails.size,
    sent,
    // Sent and tagged, but not subscribed in Mailchimp (they unsubscribed
    // earlier, or are pending/cleaned), so a campaign won't reach them.
    not_subscribed: notSubscribed,
    failed: emails.size - sent,
    problems,
  });
});
