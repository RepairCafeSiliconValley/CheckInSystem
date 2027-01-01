// The weight typed for an item, in kilograms (work_orders.weight_kg).

// The most the numeric(6,2) column holds.
export const MAX_WEIGHT_KG = 9999.99;

// Blank weight means "not weighed" — store NULL rather than 0. Anything
// unparseable also becomes NULL so NaN can never reach the numeric column.
export function parseWeight(v) {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Whether the database would accept this parsed weight. It rounds to two
// decimals before checking the maximum.
export function isValidWeight(kg) {
  return kg === null || (kg >= 0 && Math.round(kg * 100) / 100 <= MAX_WEIGHT_KG);
}

export const WEIGHT_RANGE_MESSAGE = `Weight must be between 0 and ${MAX_WEIGHT_KG} kg.`;
