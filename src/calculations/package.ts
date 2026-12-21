import type { Input, Settings } from "../storage/model";

const itemFields = {
  l: "iteml",
  w: "itemw",
  h: "itemh",
  kg: "itemKg",
} as const;
type Field = keyof typeof itemFields;
type Specs = Partial<Record<Field | (typeof itemFields)[Field], number>>;

// Before 1.0.2 installing this machine's freight rates also saved false,
// with no signal differentiating that default from an explicit decision.
export function autoEstimateEnabled(s: Settings) {
  return s.estimatePreferenceSet ? s.allowItemEstimate !== false : true;
}

// Resolve the four inputs once for freight, placement, FBA, storage and profit.
// Never persist estimates as packaging or let them mask a later package reading.
export function resolvePack(
  specs: Specs,
  patch: Partial<Input>,
  enabled: boolean,
) {
  const allow = patch.itemEstimate ?? enabled;
  const pack: Partial<Record<Field, number>> = {};
  const approx: Field[] = [];
  const missing: Field[] = [];
  const available: Field[] = [];
  for (const k of Object.keys(itemFields) as Field[]) {
    const savedEstimate = patch.approx?.includes(k);
    const manual = savedEstimate ? undefined : patch[k];
    const item = specs[itemFields[k]];
    const measured = manual ?? specs[k];
    if (measured !== undefined) pack[k] = measured;
    else if (allow && item && item > 0) {
      pack[k] = item;
      approx.push(k);
    } else {
      missing.push(k);
      if (item && item > 0) available.push(k);
    }
  }
  return { pack, approx, missing, available };
}
