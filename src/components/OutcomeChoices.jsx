import { Icon } from "./TabIcons";
import { OUTCOMES } from "../lib/constants";

// Deliberately not the check and X of the item actions (ItemActions.jsx),
// which mean Record Outcome and Cancel item.
const OUTCOME_ICONS = {
  Fixed: (
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
  ),
  Diagnosed: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20.5 20.5-4.5-4.5" />
    </>
  ),
  "Not Fixed": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.7 5.7l12.6 12.6" />
    </>
  ),
  "Taken Home": <path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6" />,
};

// The outcome picker, shared by the desk (RecordOutcome) and the ticket page
// (OutcomePanel) so an outcome looks the same on both. These choose an answer
// rather than act, so the picked one is filled navy, like the active tab.
//
// `singleRow` is the desk's compact row, matching the item actions it opens
// from. The ticket page keeps big two-by-two buttons: fixers are on phones.
export default function OutcomeChoices({
  selected,
  onSelect,
  disabled = false,
  singleRow = false,
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${singleRow ? 4 : 2}, minmax(0, 1fr))`,
        gap: singleRow ? 5 : 8,
      }}
    >
      {OUTCOMES.map((o) => {
        const isSelected = o === selected;
        return (
          <button
            key={o}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(o)}
            disabled={disabled}
            style={{
              display: "flex",
              flexDirection: singleRow ? "column" : "row",
              alignItems: "center",
              justifyContent: "center",
              gap: singleRow ? 4 : 8,
              padding: singleRow ? "8px 0" : "14px 8px",
              borderRadius: "10px",
              border: `1.5px solid ${isSelected ? "#1e3a6e" : "#d0d5dd"}`,
              background: isSelected ? "#1e3a6e" : "#fff",
              color: isSelected ? "#fff" : "#1e3a6e",
              fontFamily: "'Outfit', sans-serif",
              fontSize: singleRow ? "11px" : "14px",
              fontWeight: 600,
              lineHeight: 1.2,
              opacity: disabled ? 0.5 : 1,
              cursor: disabled ? "not-allowed" : "pointer",
              transition: "all 0.15s",
            }}
          >
            <Icon>{OUTCOME_ICONS[o]}</Icon>
            {o}
          </button>
        );
      })}
    </div>
  );
}
