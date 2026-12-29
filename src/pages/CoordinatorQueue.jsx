import { useState, useEffect, useCallback, useMemo } from "react";
import Card from "../components/Card";
import Badge from "../components/Badge";
import StatusBadge from "../components/StatusBadge";
import {
  fetchVisitorGroups,
  fetchEvents,
  subscribeToEvent,
} from "../lib/store";
import { computeMetrics, formatClockTime, submittedStamp } from "../lib/metrics";
import { STATUSES } from "../lib/constants";

// Submission time for the top-right corner of a queue card. Same stamp the
// visitor's printed ticket carries — both go through submittedStamp().
//
// Labelled "Submitted" to match the status of the same name; "Checked-In" is
// already taken by pending_assignment, which is a later moment.
function SubmittedTime({ group }) {
  const at = formatClockTime(submittedStamp(group.attendee, group.orders));
  if (!at) return null;
  return (
    <div
      style={{
        flexShrink: 0,
        alignSelf: "flex-start",
        marginLeft: 8,
        textAlign: "right",
      }}
    >
      <div
        style={{
          fontFamily: "'Outfit', sans-serif",
          fontSize: "9px",
          fontWeight: 700,
          letterSpacing: "0.5px",
          textTransform: "uppercase",
          color: "#98a2b3",
          whiteSpace: "nowrap",
        }}
      >
        Submitted
      </div>
      <div
        style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: "12px",
          color: "#667085",
          whiteSpace: "nowrap",
          marginTop: 1,
        }}
      >
        {at}
      </div>
    </div>
  );
}

// The fixer to show and search for on an item. Undoing an outcome or a cancel
// keeps fixer_name on an item that is back on the board, where nobody has it,
// so the name only counts once the item is with a fixer or finished.
const shownFixer = (o) =>
  ["assigned", "completed", "canceled"].includes(o.status)
    ? o.fixer_name?.trim() || ""
    : "";

// What the card says before the fixer's name. A cancelled item may have been
// with a fixer, but nobody completed it.
const FIXER_LABELS = {
  assigned: "Currently with",
  completed: "Completed by",
  canceled: "Was with",
};

export default function CoordinatorQueue({
  onSelectVisitor,
  selectedEventId,
  onEventChange,
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [visitorGroups, setVisitorGroups] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!selectedEventId) return;
    try {
      const groups = await fetchVisitorGroups(selectedEventId);
      setVisitorGroups(groups);
    } catch (err) {
      console.error("Failed to load queue:", err);
    }
    setLoading(false);
  }, [selectedEventId]);

  useEffect(() => {
    // Only feeds the event selector; Portal reports a failed events
    // fetch, so a failure here just leaves the selector empty.
    fetchEvents()
      .then(setEvents)
      .catch((err) => console.error("Failed to load events:", err));
  }, []);

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [loadData]);

  // Realtime subscription
  useEffect(() => {
    if (!selectedEventId) return;
    const unsubscribe = subscribeToEvent(selectedEventId, loadData);
    return unsubscribe;
  }, [selectedEventId, loadData]);

  const selectedEvent = events.find((e) => e.id === selectedEventId);

  const filtered = visitorGroups.filter((g) => {
    const matchesFilter =
      filter === "all" || g.orders.some((o) => o.status === filter);
    const q = search.toLowerCase();
    if (!q) return matchesFilter;
    const matchesSearch =
      g.attendee?.first_name?.toLowerCase().includes(q) ||
      g.attendee?.last_name?.toLowerCase().includes(q) ||
      g.attendee?.email?.toLowerCase().includes(q) ||
      g.attendee?.phone?.toLowerCase().includes(q) ||
      g.attendee?.zip_code?.toLowerCase().includes(q) ||
      g.orders.some(
        (o) =>
          o.code.toLowerCase().includes(q) ||
          o.item_name.toLowerCase().includes(q) ||
          shownFixer(o).toLowerCase().includes(q),
      );
    return matchesFilter && matchesSearch;
  });

  const allOrders = visitorGroups.flatMap((g) => g.orders);

  // Same computation the Metrics tab uses, so the two can't disagree.
  const m = useMemo(
    () =>
      computeMetrics({
        attendees: visitorGroups.map((g) => g.attendee).filter(Boolean),
        orders: allOrders,
      }),
    // allOrders is derived from visitorGroups, so that's the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visitorGroups],
  );

  // Every chip counts ITEMS. Client-level figures live in the summary above —
  // previously "All" counted visitors while the rest counted items, which made
  // the numbers look like they didn't add up.
  const filterButtons = [
    { key: "all", label: "All", count: m.items.total },
    ...STATUSES.map((s) => ({
      key: s.key,
      label: s.label,
      count: m.pipeline.find((p) => p.key === s.key)?.count ?? 0,
    })),
  ];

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
        Loading queue...
      </p>
    );
  }

  return (
    <div>
      {/* Event selector */}
      <div style={{ marginBottom: 12 }}>
        <select
          value={selectedEventId}
          onChange={(e) => onEventChange(e.target.value)}
          style={{
            width: "100%",
            padding: "10px 32px 10px 12px",
            borderRadius: "10px",
            border: "1.5px solid #d0d5dd",
            fontFamily: "'Outfit', sans-serif",
            fontSize: "14px",
            fontWeight: 600,
            color: "#1e3a6e",
            background: "#fff",
            outline: "none",
            appearance: "none",
            boxSizing: "border-box",
            backgroundImage: `url("data:image/svg+xml,%3Csvg width='12' height='8' viewBox='0 0 12 8' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%23667085' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`,
            backgroundRepeat: "no-repeat",
            backgroundPosition: "right 12px center",
            cursor: "pointer",
          }}
        >
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.name} — {ev.date}
              {ev.location ? ` (${ev.location})` : ""}
            </option>
          ))}
        </select>
      </div>

      <h2
        style={{
          fontFamily: "'Outfit', sans-serif",
          fontSize: "22px",
          fontWeight: 700,
          color: "#1d2939",
          margin: "0 0 4px 0",
        }}
      >
        Queue
      </h2>
      <p
        style={{
          fontFamily: "'Outfit', sans-serif",
          fontSize: "13px",
          color: "#667085",
          margin: "0 0 2px 0",
        }}
      >
        {selectedEvent?.name || "—"}
      </p>
      <p
        style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: "12px",
          color: "#475467",
          margin: "0 0 16px 0",
        }}
      >
        {m.clients.total} clients{" "}
        <span style={{ color: m.clients.waiting ? "#b54708" : "#98a2b3" }}>
          ({m.clients.waiting} waiting)
        </span>{" "}
        · {m.items.total} items
      </p>

      <div style={{ marginBottom: 12 }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, email, phone, ID, item, or fixer..."
          style={{
            width: "100%",
            padding: "11px 14px",
            borderRadius: "10px",
            border: "1.5px solid #d0d5dd",
            fontFamily: "'Outfit', sans-serif",
            fontSize: "14px",
            color: "#1d2939",
            background: "#fff",
            boxSizing: "border-box",
            outline: "none",
          }}
          onFocus={(e) => (e.target.style.borderColor = "#1e3a6e")}
          onBlur={(e) => (e.target.style.borderColor = "#d0d5dd")}
        />
      </div>

      <div
        style={{ display: "flex", gap: 6, marginBottom: 16, overflowX: "auto" }}
      >
        {filterButtons.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            style={{
              padding: "6px 12px",
              borderRadius: "8px",
              border: "none",
              fontFamily: "'Outfit', sans-serif",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap",
              transition: "all 0.15s",
              background: filter === f.key ? "#1e3a6e" : "#f0f2f5",
              color: filter === f.key ? "#fff" : "#667085",
            }}
          >
            {f.label} ({f.count})
          </button>
        ))}
      </div>

      {filtered.length === 0 && (
        <div style={{ textAlign: "center", padding: "32px 16px" }}>
          <p
            style={{
              fontFamily: "'Outfit', sans-serif",
              fontSize: "14px",
              color: "#98a2b3",
            }}
          >
            {search ? "No results found." : "No clients in this category."}
          </p>
        </div>
      )}

      {filtered.map((g) => (
        <Card
          key={g.attendee?.id}
          onClick={() => onSelectVisitor(g.attendee?.id)}
          style={{ marginBottom: 10, padding: "16px" }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span
                  style={{
                    fontFamily: "'Outfit', sans-serif",
                    fontSize: "16px",
                    fontWeight: 700,
                    color: "#1d2939",
                  }}
                >
                  {g.attendee?.first_name} {g.attendee?.last_name}
                </span>
                {g.attendee?.is_volunteer && (
                  <span
                    style={{
                      fontFamily: "'Outfit', sans-serif",
                      fontSize: "10px",
                      fontWeight: 700,
                      color: "#1e3a6e",
                      background: "#e8f0fe",
                      padding: "1px 6px",
                      borderRadius: "4px",
                    }}
                  >
                    VOL
                  </span>
                )}
              </div>
              <div
                style={{
                  fontFamily: "'Outfit', sans-serif",
                  fontSize: "12px",
                  color: "#98a2b3",
                  marginTop: 1,
                  overflowWrap: "anywhere",
                }}
              >
                {[g.attendee?.email, g.attendee?.phone, g.attendee?.zip_code]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
            <SubmittedTime group={g} />
          </div>
          {g.orders.map((o) => (
            <div
              key={o.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "8px 10px",
                background: "#f8f9fb",
                borderRadius: "8px",
                marginTop: 6,
              }}
            >
              <span
                style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: "13px",
                  fontWeight: 700,
                  color: "#1e3a6e",
                }}
              >
                {o.code}
              </span>
              <span
                style={{
                  fontFamily: "'Outfit', sans-serif",
                  fontSize: "13px",
                  color: "#344054",
                  flex: 1,
                  minWidth: 0,
                  overflowWrap: "anywhere",
                }}
              >
                {o.item_name}
                {shownFixer(o) && (
                  <span
                    style={{
                      display: "block",
                      fontSize: "12px",
                      color: "#667085",
                      marginTop: 1,
                    }}
                  >
                    {FIXER_LABELS[o.status]} {shownFixer(o)}
                  </span>
                )}
              </span>
              <Badge
                text={`P${o.priority}`}
                color={o.priority === 1 ? "#1e3a6e" : "#e07850"}
              />
              <StatusBadge status={o.status} />
              {o.outcome && (
                <span
                  style={{
                    fontFamily: "'Outfit', sans-serif",
                    fontSize: "11px",
                    color: o.outcome === "Taken Home" ? "#98a2b3" : "#2e7d32",
                    fontWeight: 600,
                  }}
                >
                  {o.outcome}
                </span>
              )}
            </div>
          ))}
        </Card>
      ))}
    </div>
  );
}
