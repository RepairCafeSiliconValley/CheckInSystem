import { Icon } from "./TabIcons";

const PRINTED = ["pending_assignment", "assigned"];

// Every action, always in this order, with the statuses it applies to. A
// button that doesn't apply is disabled rather than removed, so each action
// keeps its place on the card whatever the item's status.
const ACTIONS = [
  {
    key: "assign",
    label: "Assign to Fixer",
    // Printed and waiting on the board: the desk can claim it for a fixer who
    // took the ticket without scanning.
    statuses: ["pending_assignment"],
    icon: (
      <>
        <circle cx="10" cy="8" r="4" />
        <path d="M3 20c0-3.6 3.1-6 7-6 1.5 0 2.9.4 4 1M18 14v6M15 17h6" />
      </>
    ),
  },
  {
    key: "unclaim",
    label: "Add Back to Board",
    statuses: ["assigned"],
    icon: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  },
  {
    key: "outcome",
    label: "Record Outcome",
    statuses: PRINTED,
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12.5 2.7 2.7L16 9.5" />
      </>
    ),
  },
  {
    key: "reprint",
    label: "Reprint Ticket",
    statuses: PRINTED,
    icon: (
      <>
        <path d="M7 8V3h10v5M7 17H4v-9h16v9h-3" />
        <path d="M7 14h10v7H7z" />
      </>
    ),
  },
  {
    key: "cancel",
    label: "Cancel item",
    statuses: ["pending", ...PRINTED],
    danger: true,
    icon: <path d="M6 6l12 12M18 6 6 18" />,
  },
];

function colours(enabled, danger) {
  if (!enabled) {
    return { background: "#f9fafb", color: "#b8bfca", border: "1.5px solid #eaecf0" };
  }
  return danger
    ? { background: "#fef3f2", color: "#b42318", border: "1.5px solid #fecdca" }
    : { background: "#fff", color: "#1e3a6e", border: "1.5px solid #d0d5dd" };
}

// The row of actions on an unfinished item's card. `onAction` gets the key of
// the button pressed. The label sits under the icon: on one line on a desktop,
// on two on a phone.
export default function ItemActions({ status, onAction }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
        gap: 5,
      }}
    >
      {ACTIONS.map(({ key, label, statuses, danger, icon }) => {
        const enabled = statuses.includes(status);
        return (
          <button
            key={key}
            type="button"
            disabled={!enabled}
            onClick={() => onAction(key)}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
              padding: "8px 0",
              borderRadius: "10px",
              fontFamily: "'Outfit', sans-serif",
              fontSize: "11px",
              fontWeight: 600,
              lineHeight: 1.2,
              cursor: enabled ? "pointer" : "not-allowed",
              ...colours(enabled, danger),
            }}
          >
            <Icon>{icon}</Icon>
            {label}
          </button>
        );
      })}
    </div>
  );
}
