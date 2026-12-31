import { useState, useEffect, useLayoutEffect, useRef } from "react";
import Card from "../components/Card";
import Input from "../components/Input";
import Checkbox from "../components/Checkbox";
import Select from "../components/Select";
import TextArea from "../components/TextArea";
import Button from "../components/Button";
import Modal from "../components/Modal";
import ItemActions from "../components/ItemActions";
import Badge from "../components/Badge";
import StatusBadge from "../components/StatusBadge";
import RecordOutcome from "../components/RecordOutcome";
import ReasonPicker from "../components/ReasonPicker";
import ExtraItemForm from "../components/ExtraItemForm";
import AssignFixer from "../components/AssignFixer";
import ClaimResultBanner from "../components/ClaimResultBanner";
import { CATEGORIES, CANCEL_REASONS } from "../lib/constants";
import { isTextablePhone } from "../lib/textMessage";
import { WEIGHT_RANGE_MESSAGE, isValidWeight, parseWeight } from "../lib/weight";
import {
  fetchVisitorDetail,
  updateAttendee,
  updateWorkOrder,
  unclaimWorkOrder,
  addExtraWorkOrder,
  claimAndNotify,
  fetchWorkOrderClaim,
} from "../lib/store";

// A weight the database would refuse. Kept apart from other failed saves so the
// desk is told to fix the weight, not to check the connection.
class WeightError extends Error {
  constructor(itemName) {
    super();
    this.itemName = itemName || "an item";
    this.message = this.describe();
  }

  describe(outcome = "") {
    return `Couldn't save the weight of ${this.itemName}${outcome}. ${WEIGHT_RANGE_MESSAGE}`;
  }
}

// An item's editable fields as they would be written to work_orders.
function itemFields(e) {
  return {
    item_name: e.item_name.trim(),
    category: e.category,
    description: e.description.trim(),
    fixer_name: e.fixer_name.trim(),
    weight_kg: parseWeight(e.weight_kg),
  };
}

// Collapses an open action panel back to the button row. Same de-emphasised
// link the cancel picker has always used, shared by all the panels.
function NeverMind({ onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        marginTop: 8,
        background: "none",
        border: "none",
        fontFamily: "'Outfit', sans-serif",
        fontSize: "12px",
        color: "#98a2b3",
        cursor: "pointer",
        padding: 0,
      }}
    >
      Never mind
    </button>
  );
}

export default function CoordinatorVisitorDetail({
  attendeeId,
  onBack,
  onPrint,
  setLeaveGuard,
}) {
  const [attendee, setAttendee] = useState(null);
  const [orders, setOrders] = useState([]);
  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  // Set while a save has failed: { message, canLeave }. canLeave offers a way
  // back to the queue when it was leaving that failed to save.
  const [saveError, setSaveError] = useState(null);

  // Editable visitor fields
  const [attFirstName, setAttFirstName] = useState("");
  const [attLastName, setAttLastName] = useState("");
  const [attEmail, setAttEmail] = useState("");
  const [attPhone, setAttPhone] = useState("");
  const [attZipCode, setAttZipCode] = useState("");

  // Editable item fields — keyed by work order id
  const [itemEdits, setItemEdits] = useState({});

  // Which work order has an action panel open, and which one: "assign",
  // "outcome", "cancel" or "unclaim". One at a time across the whole page — each item's
  // actions collapse to a button stack until one is chosen, so the card stays
  // short for the common case where nothing is recorded at the desk.
  const [action, setAction] = useState(null); // { id, mode } | null
  const actionFor = (id) => (action?.id === id ? action.mode : null);

  // Set to a work order id when its unclaim fails, so the message lands on the
  // right card. Cleared whenever a panel opens or closes, so reopening one
  // never shows a stale failure.
  const [unclaimError, setUnclaimError] = useState(null);

  // The desk's "Assign to Fixer". assignError is { id, message } when an
  // assign didn't happen; assignResult is { id, name, result } — what
  // claim-and-notify said about the text — shown once on that card after a
  // successful assign. Both clear when any panel opens or closes.
  const [assignError, setAssignError] = useState(null);
  const [assignResult, setAssignResult] = useState(null);

  // Whether the "Add Item" form is open.
  const [addingExtra, setAddingExtra] = useState(false);

  // Set while the "Ticket not printed" warning is up: { label, go }, where go
  // finishes leaving and label is the button that does it.
  const [leaving, setLeaving] = useState(null);

  // Every way off this screen inside the portal comes through here (← Queue
  // below; the tab bar and Logout through setLeaveGuard). A Submitted item has
  // never been approved and printed, so its ticket would never reach the board.
  const hasPending = orders.some((o) => o.status === "pending");
  useEffect(() => {
    setLeaveGuard((label, go) => {
      if (hasPending) setLeaving({ label, go });
      else go();
    });
    return () => setLeaveGuard(null);
  }, [hasPending, setLeaveGuard]);

  const clearActionMessages = () => {
    setUnclaimError(null);
    setAssignError(null);
    setAssignResult(null);
  };
  const openAction = (id, mode) => {
    clearActionMessages();
    setAction({ id, mode });
  };
  const closeAction = () => {
    clearActionMessages();
    setAction(null);
  };

  // Refs to always have latest values in async callbacks without stale closures
  const attFirstNameRef = useRef("");
  const attLastNameRef = useRef("");
  const attEmailRef = useRef("");
  const attPhoneRef = useRef("");
  const attZipCodeRef = useRef("");
  const itemEditsRef = useRef({});
  const ordersRef = useRef([]);
  // Per item, the field values last loaded from or written to the database.
  // Saves send only the fields that differ, so a value someone else changed
  // while this screen was open (a fixer claiming by QR sets fixer_name) isn't
  // overwritten with the stale copy shown here.
  const itemSavedRef = useRef({});

  // Synced after every commit, before the browser can fire the next blur.
  useLayoutEffect(() => {
    attFirstNameRef.current = attFirstName;
    attLastNameRef.current = attLastName;
    attEmailRef.current = attEmail;
    attPhoneRef.current = attPhone;
    attZipCodeRef.current = attZipCode;
    itemEditsRef.current = itemEdits;
    ordersRef.current = orders;
  });

  const showSaved = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const applyVisitor = ({ attendee: att, orders: wo, event: ev }) => {
    setAttendee(att);
    setOrders(wo);
    setEvent(ev);
    setAttFirstName(att.first_name);
    setAttLastName(att.last_name);
    setAttEmail(att.email || "");
    setAttPhone(att.phone || "");
    setAttZipCode(att.zip_code || "");
    const edits = {};
    const saved = {};
    wo.forEach((w) => {
      edits[w.id] = {
        item_name: w.item_name || "",
        category: w.category,
        description: w.description || "",
        fixer_name: w.fixer_name || "",
        weight_kg: w.weight_kg ?? "",
      };
      saved[w.id] = itemFields(edits[w.id]);
    });
    itemSavedRef.current = saved;
    setItemEdits(edits);
  };

  const loadData = async () => {
    try {
      applyVisitor(await fetchVisitorDetail(attendeeId));
    } catch (err) {
      console.error("Failed to load visitor:", err);
    }
    setLoading(false);
  };

  // State is set from the promise callbacks, not in the effect body.
  useEffect(() => {
    fetchVisitorDetail(attendeeId)
      .then(applyVisitor)
      .catch((err) => console.error("Failed to load visitor:", err))
      .finally(() => setLoading(false));
  }, [attendeeId]);

  if (loading) {
    return (
      <p
        style={{
          fontFamily: "'Outfit', sans-serif",
          color: "#667085",
          textAlign: "center",
          padding: 32,
        }}
      >
        Loading...
      </p>
    );
  }

  if (!attendee) {
    return (
      <div>
        <Button variant="ghost" onClick={onBack}>
          ← Back
        </Button>
        <p>Client not found.</p>
      </div>
    );
  }

  // What this event collects. Default to shown for contact fields so an event
  // row predating the migration behaves as before; weight is opt-in.
  const collectEmail = event?.collect_email !== false;
  const collectPhone = event?.collect_phone !== false;
  const collectWeight = event?.collect_weight === true;

  // Whether putting an item back on the board will actually summon this client
  // again. The same three gates claim-and-notify applies, in the same order, so
  // the confirm never promises a text that can't be sent. Note this tests
  // collect_phone strictly rather than reusing collectPhone above: that one
  // defaults a legacy null to true for field display, while the claim flow
  // treats a null as messaging off.
  const clientCanBeTexted =
    Boolean(event?.collect_phone) &&
    Boolean(attendee.text_message_opt_in) &&
    isTextablePhone(attendee.phone);

  const updateItem = (woId, field, value) => {
    setItemEdits((prev) => ({
      ...prev,
      [woId]: { ...prev[woId], [field]: value },
    }));
  };

  const failSave = (err, { outcome = "", canLeave = false } = {}) => {
    console.error("Failed to save:", err);
    setSaved(false);
    setSaveError({
      message:
        err instanceof WeightError
          ? err.describe(outcome)
          : `Couldn't save your changes${outcome}. Check your connection and try again.`,
      canLeave,
    });
  };

  const writeAttendee = () =>
    updateAttendee(attendeeId, {
      first_name: attFirstNameRef.current.trim(),
      last_name: attLastNameRef.current.trim(),
      email: attEmailRef.current.trim() || null,
      phone: attPhoneRef.current.trim() || null,
      zip_code: attZipCodeRef.current.trim(),
    });

  // Save only attendee fields (on blur of any attendee text input). After a
  // failed save, any later one retries everything, so "Saved" never hides an
  // edit that is still unsaved.
  const saveAttendee = async () => {
    try {
      if (saveError) await saveAll();
      else await writeAttendee();
      showSaved();
    } catch (err) {
      failSave(err);
    }
  };

  // Writes only the fields of one item edited here since they were loaded or
  // last saved (see itemSavedRef). Returns whether anything was written. An
  // invalid weight is left out and reported after the other fields are saved.
  const saveItemChanges = async (woId) => {
    const e = itemEditsRef.current[woId];
    if (!e) return false;
    const next = itemFields(e);
    const saved = itemSavedRef.current[woId] || {};
    const changes = {};
    for (const [field, value] of Object.entries(next)) {
      if (value !== saved[field]) changes[field] = value;
    }
    const badWeight = "weight_kg" in changes && !isValidWeight(changes.weight_kg);
    if (badWeight) delete changes.weight_kg;
    const changed = Object.keys(changes).length > 0;
    if (changed) {
      await updateWorkOrder(woId, changes);
      itemSavedRef.current[woId] = { ...saved, ...changes };
    }
    if (badWeight) throw new WeightError(next.item_name);
    return changed;
  };

  // Save only a single work order (on blur or category change)
  const saveWorkOrder = async (woId) => {
    try {
      if (saveError) {
        await saveAll();
        showSaved();
      } else if (await saveItemChanges(woId)) showSaved();
    } catch (err) {
      failSave(err);
    }
  };

  // Save everything — used before printing, assigning, adding an item and going
  // back. Rejects if anything wasn't saved, so the caller must not carry on as
  // if it was. An invalid weight doesn't keep the other items from saving.
  const saveAll = async () => {
    await writeAttendee();
    let weightError = null;
    for (const wo of ordersRef.current) {
      try {
        await saveItemChanges(wo.id);
      } catch (err) {
        if (!(err instanceof WeightError)) throw err;
        weightError ??= err;
      }
    }
    if (weightError) throw weightError;
    setSaveError(null);
  };

  const saveAndGoBack = async () => {
    try {
      await saveAll();
    } catch (err) {
      setLeaving(null);
      failSave(err, { canLeave: true });
      return;
    }
    onBack();
  };

  const handleBack = () => {
    if (hasPending) setLeaving({ label: "Back to Queue without printing", go: saveAndGoBack });
    else saveAndGoBack();
  };

  const pendingCount = orders.filter((o) => o.status === "pending").length;
  const checkedInCount = orders.filter(
    (o) => o.status === "pending_assignment",
  ).length;
  const allCategoriesAssigned = orders
    .filter((o) => o.status === "pending")
    .every(
      (o) =>
        (itemEdits[o.id]?.category || o.category) &&
        (itemEdits[o.id]?.category || o.category) !== "",
    );

  // The desk may add as many items as needed, before or after printing and
  // whatever the event's max_items (that only limits the public check-in
  // form). An item added after printing is approved and printed on its own
  // (see approveAndPrint).
  const addExtraItem = async (fields) => {
    // Save typed-but-unsaved edits first; loadData() below replaces them.
    await saveAll();
    await addExtraWorkOrder(attendeeId, fields);
    setAddingExtra(false);
    await loadData();
  };

  // The preview reads the items back from the database, so opening it after a
  // failed save would print tickets without what was just typed (issue #62: a
  // ticket with no category).
  const saveThenPrint = async (ids) => {
    try {
      await saveAll();
    } catch (err) {
      failSave(err, { outcome: ", so nothing was printed" });
      return;
    }
    try {
      await onPrint(attendeeId, ids);
    } catch (err) {
      console.error("Failed to load print data:", err);
      setSaveError({
        message:
          "Couldn't load the ticket, so nothing was printed. Check your connection and try again.",
        canLeave: false,
      });
    }
  };

  // Previews only the items approved here, so tickets already on the board
  // aren't printed twice when an item is added after the first print. The items
  // stay Submitted until Print is pressed on the preview (see PrintTickets).
  const approveAndPrint = () =>
    saveThenPrint(orders.filter((wo) => wo.status === "pending").map((wo) => wo.id));

  // Both reprints save first too: the usual reason to reprint is a correction
  // just typed.
  const reprintOne = (woId) => saveThenPrint([woId]);
  const reprintAll = () => saveThenPrint();

  // For the desk's one-click changes, which have no form to show an error in.
  const saveChange = async (write) => {
    try {
      await write();
    } catch (err) {
      failSave(err);
      return;
    }
    setSaveError(null);
    await loadData();
  };

  const setOrderOutcome = async (woId, outcome, notFixedReason = null, notFixedNote = null) => {
    const e = itemEdits[woId];
    const updates = {
      outcome,
      not_fixed_reason: notFixedReason,
      not_fixed_note: notFixedNote?.trim() || null,
      status: "completed",
      completed_at: new Date().toISOString(),
    };
    if (e?.fixer_name?.trim()) updates.fixer_name = e.fixer_name.trim();
    await updateWorkOrder(woId, updates);
    setSaveError(null);
    closeAction();
    await loadData();
  };

  // Cancel is available at any point before an outcome is recorded (pending,
  // pending_assignment or assigned). Canceled rows keep outcome=null; the why
  // lives in cancel_reason.
  const cancelOrder = (woId, reason, note = null) =>
    saveChange(async () => {
      await updateWorkOrder(woId, {
        status: "canceled",
        outcome: null,
        cancel_reason: reason,
        cancel_note: note?.trim() || null,
        completed_at: new Date().toISOString(),
      });
      closeAction();
    });

  // The client was summoned but never came to the desk: put the item back on
  // the board. Clears the fixer and returns it to Checked-In, and supersedes
  // the prior summons so whoever claims it next texts the client again.
  const unclaimOrder = async (woId) => {
    setUnclaimError(null);
    try {
      await unclaimWorkOrder(woId);
      closeAction();
      await loadData();
    } catch (err) {
      console.error("Failed to put item back on the board:", err);
      setUnclaimError(woId);
    }
  };

  // The desk claims a printed item for a fixer who took the ticket without
  // scanning it. Goes through the same Edge Function as the QR claim, so the
  // item lands in the same state (With Fixer, fixer_name, assigned_at) and the
  // client is texted under the same rules.
  //
  // claim-and-notify only refuses completed or canceled items, so it would
  // overwrite a fixer who claimed by QR while this screen was open. Re-reading
  // the row first closes all but a tiny window, without changing the function.
  const assignOrder = async (woId, fixerName, sendText) => {
    clearActionMessages();
    try {
      await saveAll();
      const current = await fetchWorkOrderClaim(woId);
      if (current.status !== "pending_assignment") {
        closeAction();
        await loadData();
        setAssignError({
          id: woId,
          message:
            current.status === "assigned" && current.fixer_name
              ? `This item is already with ${current.fixer_name}.`
              : "This item changed in the meantime, so it wasn't assigned.",
        });
        return;
      }
      const result = await claimAndNotify(woId, fixerName, { sendText });
      closeAction();
      await loadData();
      setAssignResult({ id: woId, name: fixerName, result });
    } catch (err) {
      console.error("Failed to assign item:", err);
      setAssignError({
        id: woId,
        message:
          err instanceof WeightError
            ? err.message
            : "Couldn't assign it. Please refresh and try again.",
      });
    }
  };

  // Revert a completed OR canceled item back into the active flow. Items canceled
  // before their ticket was printed (no printed_at) go back to 'pending'.
  // fixer_name is kept so re-recording the outcome doesn't lose who worked on it.
  // assigned_at is cleared: the item is back to Checked-In (unclaimed), matching
  // what unclaim_work_order does. A blank assigned_at always means "not claimed"
  // (by a QR scan or a desk assign); recording an outcome never fills it in.
  const editOutcome = (woId) => {
    const wo = orders.find((o) => o.id === woId);
    return saveChange(() =>
      updateWorkOrder(woId, {
        status: wo?.printed_at ? "pending_assignment" : "pending",
        outcome: null,
        cancel_reason: null,
        cancel_note: null,
        not_fixed_reason: null,
        not_fixed_note: null,
        completed_at: null,
        assigned_at: null,
      }),
    );
  };

  return (
    <div>
      {leaving && (
        <Modal
          title={pendingCount === 1 ? "Ticket not printed" : "Tickets not printed"}
          onClose={() => setLeaving(null)}
        >
          <p
            style={{
              fontFamily: "'Outfit', sans-serif",
              fontSize: "14px",
              color: "#475467",
              margin: "0 0 16px 0",
              lineHeight: 1.5,
            }}
          >
            {pendingCount === 1
              ? "1 item hasn't been approved and printed, so fixers won't see it on the board."
              : `${pendingCount} items haven't been approved and printed, so fixers won't see them on the board.`}
            {!allCategoriesAssigned &&
              " Assign a category to each item before printing."}
          </p>
          <div style={{ display: "grid", gap: 8 }}>
            {allCategoriesAssigned ? (
              <Button
                variant="coral"
                onClick={() => {
                  setLeaving(null);
                  approveAndPrint();
                }}
              >
                Approve & Print
              </Button>
            ) : (
              <Button variant="coral" onClick={() => setLeaving(null)}>
                Assign a category
              </Button>
            )}
            {/* The warning stays up until leaving unmounts this screen. */}
            <Button variant="outline" onClick={leaving.go}>
              {leaving.label}
            </Button>
          </div>
        </Modal>
      )}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 20,
        }}
      >
        <Button variant="ghost" onClick={handleBack} style={{ width: "auto" }}>
          ← Queue
        </Button>
        {saved && (
          <span
            style={{
              fontFamily: "'Outfit', sans-serif",
              fontSize: "12px",
              color: "#2e7d32",
              fontWeight: 600,
            }}
          >
            Saved
          </span>
        )}
      </div>

      {/* Sticky: the button that failed may be far down a long page. */}
      {saveError && (
        <div
          role="alert"
          style={{
            position: "sticky",
            top: 8,
            zIndex: 50,
            padding: "10px 14px",
            background: "#fef3f2",
            border: "1px solid #fecdca",
            borderRadius: "8px",
            marginBottom: 16,
            fontFamily: "'Outfit', sans-serif",
            fontSize: "13px",
            color: "#b42318",
            lineHeight: 1.5,
          }}
        >
          {saveError.message}
          {saveError.canLeave && (
            <Button
              variant="outline"
              onClick={onBack}
              style={{ marginTop: 8, fontSize: "13px", padding: "8px 12px" }}
            >
              Back to Queue without saving
            </Button>
          )}
        </div>
      )}

      {/* Visitor info */}
      <Card style={{ marginBottom: 16 }}>
        <h3
          style={{
            fontFamily: "'Outfit', sans-serif",
            fontSize: "14px",
            fontWeight: 700,
            color: "#98a2b3",
            textTransform: "uppercase",
            letterSpacing: "1px",
            margin: "0 0 12px 0",
          }}
        >
          Client
        </h3>
        <Input
          label="First Name"
          value={attFirstName}
          onChange={setAttFirstName}
          onBlur={saveAttendee}
          placeholder="First name"
          required
        />
        <Input
          label="Last Name"
          value={attLastName}
          onChange={setAttLastName}
          onBlur={saveAttendee}
          placeholder="Last name"
          required
        />
        {collectEmail && (
          <Input
            label="Email"
            value={attEmail}
            onChange={setAttEmail}
            onBlur={saveAttendee}
            placeholder="Email (optional)"
            type="email"
          />
        )}
        {collectPhone && (
          <Input
            label="Cell Phone"
            value={attPhone}
            onChange={setAttPhone}
            onBlur={saveAttendee}
            placeholder="Phone (optional)"
            type="tel"
          />
        )}
        <Input
          label="Zip Code"
          value={attZipCode}
          onChange={setAttZipCode}
          onBlur={saveAttendee}
          placeholder="Zip code"
          required
        />
        <div
          style={{
            marginTop: 12,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <Checkbox
            checked={attendee.is_volunteer || false}
            onChange={(checked) =>
              saveChange(() => updateAttendee(attendeeId, { is_volunteer: checked }))
            }
            align="center"
            gap={8}
            style={{
              fontFamily: "'Outfit', sans-serif",
              fontSize: "14px",
              fontWeight: 500,
              color: "#344054",
            }}
          >
            Client is a volunteer
          </Checkbox>
          {attendee.is_volunteer && (
            <span
              style={{
                fontFamily: "'Outfit', sans-serif",
                fontSize: "11px",
                fontWeight: 700,
                color: "#1e3a6e",
                background: "#e8f0fe",
                padding: "2px 8px",
                borderRadius: "4px",
              }}
            >
              VOL
            </span>
          )}
        </div>
      </Card>

      {/* Each item */}
      {orders.map((wo) => {
        const e = itemEdits[wo.id] || {};
        return (
          <Card
            key={wo.id}
            style={{
              marginBottom: 16,
              borderLeft: `4px solid ${wo.priority === 1 ? "#1e3a6e" : "#e07850"}`,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    fontFamily: "'Space Mono', monospace",
                    fontSize: "16px",
                    fontWeight: 700,
                    color: "#1e3a6e",
                    letterSpacing: "1px",
                  }}
                >
                  {wo.code}
                </span>
                <Badge
                  text={`Priority ${wo.priority}`}
                  color={wo.priority === 1 ? "#1e3a6e" : "#e07850"}
                />
              </div>
              <StatusBadge status={wo.status} />
            </div>

            {/* Editable fields (always visible for pending/pending_assignment) */}
            {(wo.status === "pending" ||
              wo.status === "pending_assignment") && (
              <>
                <Input
                  label="Item Name"
                  value={e.item_name || ""}
                  onChange={(v) => updateItem(wo.id, "item_name", v)}
                  onBlur={() => saveWorkOrder(wo.id)}
                  placeholder="Item name"
                  required
                />
                <Select
                  label="Category"
                  value={e.category || ""}
                  onChange={(v) => {
                    updateItem(wo.id, "category", v);
                    // Save immediately on selection — use setTimeout to let state update first
                    setTimeout(() => saveWorkOrder(wo.id), 0);
                  }}
                  options={CATEGORIES}
                  placeholder="Category"
                  required
                />
                {collectWeight && (
                  <Input
                    label="Weight (kg)"
                    value={e.weight_kg ?? ""}
                    onChange={(v) => updateItem(wo.id, "weight_kg", v)}
                    onBlur={() => saveWorkOrder(wo.id)}
                    placeholder="e.g. 2.5 (optional)"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                  />
                )}
                <TextArea
                  label="Issue"
                  value={e.description || ""}
                  onChange={(v) => updateItem(wo.id, "description", v)}
                  onBlur={() => saveWorkOrder(wo.id)}
                  placeholder="Describe the issue"
                  required
                  rows={2}
                />
              </>
            )}

            {/* Read-only summary for assigned / completed / canceled.
                'assigned' is read-only on purpose: a fixer physically has the
                item, so the coordinator shouldn't edit its details mid-repair. */}
            {(wo.status === "assigned" ||
              wo.status === "completed" ||
              wo.status === "canceled") && (
              <div style={{ marginBottom: 12 }}>
                <div
                  style={{
                    fontFamily: "'Outfit', sans-serif",
                    fontSize: "16px",
                    fontWeight: 600,
                    color: "#1d2939",
                    marginBottom: 4,
                  }}
                >
                  {wo.item_name}
                </div>
                {wo.category && <Badge text={wo.category} />}
                {collectWeight && wo.weight_kg != null && (
                  <Badge text={`${wo.weight_kg} kg`} />
                )}
                <p
                  style={{
                    fontFamily: "'Outfit', sans-serif",
                    fontSize: "13px",
                    color: "#667085",
                    margin: "8px 0 0 0",
                    lineHeight: 1.5,
                  }}
                >
                  {wo.description}
                </p>
                {/* Who has the item. For 'assigned' this is the only place it
                    shows — the outcome panel that used to carry it is collapsed
                    behind a button now. */}
                {wo.status === "assigned" && wo.fixer_name && (
                  <p
                    style={{
                      fontFamily: "'Outfit', sans-serif",
                      fontSize: "13px",
                      fontWeight: 600,
                      color: "#6941c6",
                      margin: "8px 0 0 0",
                    }}
                  >
                    With {wo.fixer_name}
                  </p>
                )}
              </div>
            )}

            {/* What happened to the text after the desk assigned this item.
                Shown once, on the card it was for. */}
            {assignResult?.id === wo.id && (
              <div style={{ marginTop: 12 }}>
                <ClaimResultBanner
                  result={assignResult.result}
                  clientName={attFirstName || "the client"}
                  title={`Assigned to ${assignResult.name}.`}
                  showThanks={false}
                />
              </div>
            )}

            {/* Why an assign didn't happen. Outside the actions block because
                a lost race leaves the item With Fixer or finished. */}
            {assignError?.id === wo.id && (
              <p
                style={{
                  fontFamily: "'Outfit', sans-serif",
                  fontSize: "13px",
                  color: "#b42318",
                  margin: "12px 0 0 0",
                }}
              >
                {assignError.message}
              </p>
            )}

            {/* Per-item actions. Collapsed to a button row by default: the
                outcome panel used to sit open on every Checked-In and With
                Fixer card, and it is rarely filled in at the desk. Each button
                swaps the row for its own panel; "Never mind" brings it back. */}
            {(wo.status === "pending" ||
              wo.status === "pending_assignment" ||
              wo.status === "assigned") && (
              <div
                style={{
                  marginTop: 12,
                  borderTop: "1px solid #f2f4f7",
                  paddingTop: 12,
                }}
              >
                {actionFor(wo.id) === "assign" && (
                  <>
                    <AssignFixer
                      canTextClient={clientCanBeTexted}
                      onAssign={(name, sendText) =>
                        assignOrder(wo.id, name, sendText)
                      }
                    />
                    <NeverMind onClick={closeAction} />
                  </>
                )}

                {actionFor(wo.id) === "outcome" && (
                  <>
                    <RecordOutcome
                      fixerName={e.fixer_name || ""}
                      onFixerNameChange={(v) => updateItem(wo.id, "fixer_name", v)}
                      onFixerNameBlur={() => saveWorkOrder(wo.id)}
                      onRecord={(outcome, reason, note) =>
                        setOrderOutcome(wo.id, outcome, reason, note)
                      }
                    />
                    <NeverMind onClick={closeAction} />
                  </>
                )}

                {actionFor(wo.id) === "cancel" && (
                  <>
                    <ReasonPicker
                      label="Cancel reason:"
                      reasons={CANCEL_REASONS}
                      onPick={(reason, note) => cancelOrder(wo.id, reason, note)}
                    />
                    <NeverMind onClick={closeAction} />
                  </>
                )}

                {/* Unclaim asks first: it discards the fixer's name and means
                    the client gets a second text later, which the desk will be
                    asked about. Both consequences are spelled out here — and
                    the text is only promised when it can actually be sent. */}
                {actionFor(wo.id) === "unclaim" && (
                  <>
                    <p
                      style={{
                        fontFamily: "'Outfit', sans-serif",
                        fontSize: "13px",
                        color: "#475467",
                        margin: "0 0 10px 0",
                        lineHeight: 1.5,
                      }}
                    >
                      Put this item back on the board?{" "}
                      {wo.fixer_name ? (
                        <>
                          <strong>{wo.fixer_name}</strong> won't be listed as its
                          fixer any more
                        </>
                      ) : (
                        "The fixer's name will be removed"
                      )}
                      {clientCanBeTexted ? (
                        <>
                          , and {attFirstName || "the client"} will get another
                          text when the next fixer claims it.
                        </>
                      ) : (
                        ", and it'll be waiting for the next fixer."
                      )}
                    </p>
                    <Button
                      variant="primary"
                      onClick={() => unclaimOrder(wo.id)}
                      style={{ fontSize: "14px", padding: "11px 14px" }}
                    >
                      Yes, add back to board
                    </Button>
                    {unclaimError === wo.id && (
                      <p
                        style={{
                          fontFamily: "'Outfit', sans-serif",
                          fontSize: "12px",
                          color: "#b42318",
                          textAlign: "center",
                          margin: "8px 0 0 0",
                        }}
                      >
                        Couldn't put it back. Please refresh and try again.
                      </p>
                    )}
                    <NeverMind onClick={closeAction} />
                  </>
                )}

                {actionFor(wo.id) === null && (
                  <ItemActions
                    status={wo.status}
                    onAction={(action) =>
                      action === "reprint"
                        ? reprintOne(wo.id)
                        : openAction(wo.id, action)
                    }
                  />
                )}
              </div>
            )}

            {(wo.status === "completed" || wo.status === "canceled") && (
              <div style={{ marginTop: 8 }}>
                {(() => {
                  const isCanceled = wo.status === "canceled";
                  const muted = isCanceled || wo.outcome === "Taken Home";
                  return (
                    <div
                      style={{
                        padding: "10px",
                        background: muted ? "#f2f4f7" : "#e8f5e9",
                        borderRadius: "8px",
                        textAlign: "center",
                        marginBottom: 8,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "'Outfit', sans-serif",
                          fontSize: "14px",
                          fontWeight: 600,
                          color: muted ? "#667085" : "#2e7d32",
                        }}
                      >
                        {isCanceled
                          ? `Cancelled — ${wo.cancel_reason}`
                          : wo.outcome}
                      </span>
                      {wo.fixer_name && (
                        <span
                          style={{
                            fontFamily: "'Outfit', sans-serif",
                            fontSize: "12px",
                            color: "#667085",
                            marginLeft: 8,
                          }}
                        >
                          by {wo.fixer_name}
                        </span>
                      )}
                      {!isCanceled && wo.not_fixed_reason && (
                        <div
                          style={{
                            fontFamily: "'Outfit', sans-serif",
                            fontSize: "12px",
                            color: "#667085",
                            marginTop: 4,
                          }}
                        >
                          Reason: {wo.not_fixed_reason}
                        </div>
                      )}
                      {(isCanceled ? wo.cancel_note : wo.not_fixed_note) && (
                        <div
                          style={{
                            fontFamily: "'Outfit', sans-serif",
                            fontSize: "12px",
                            color: "#667085",
                            marginTop: 4,
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          Note: {isCanceled ? wo.cancel_note : wo.not_fixed_note}
                        </div>
                      )}
                    </div>
                  );
                })()}
                <Button
                  variant="ghost"
                  onClick={() => editOutcome(wo.id)}
                  style={{ fontSize: "13px", padding: "8px 12px" }}
                >
                  {wo.status === "canceled" ? "↩️ Undo Cancel" : "✏️ Edit Outcome"}
                </Button>
              </div>
            )}
          </Card>
        );
      })}

      {addingExtra ? (
        <ExtraItemForm
          collectWeight={collectWeight}
          onAdd={addExtraItem}
          onCancel={() => setAddingExtra(false)}
        />
      ) : (
        <Button
          variant="outline"
          onClick={() => setAddingExtra(true)}
          style={{ marginBottom: 16 }}
        >
          Add one more item
        </Button>
      )}

      {/* Action bar */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          marginBottom: 16,
        }}
      >
        {hasPending && (
          <>
            <Button
              variant="coral"
              onClick={approveAndPrint}
              disabled={!allCategoriesAssigned}
            >
              Approve & Print{" "}
              {orders.filter((o) => o.status === "pending").length === 1
                ? "Ticket"
                : "All Tickets"}
            </Button>
            {!allCategoriesAssigned && (
              <p
                style={{
                  fontFamily: "'Outfit', sans-serif",
                  fontSize: "13px",
                  color: "#b42318",
                  textAlign: "center",
                  margin: "4px 0 0 0",
                }}
              >
                Assign a category to each item before printing
              </p>
            )}
          </>
        )}

        {/* A single ticket is reprinted from its own card. */}
        {checkedInCount > 1 && (
          <Button variant="outline" onClick={reprintAll}>
            🖨️ Reprint All Tickets
          </Button>
        )}
      </div>
    </div>
  );
}
