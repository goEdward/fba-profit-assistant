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

export type DimKey = "l" | "w" | "h";

function floorDim(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 0;
  if (raw >= 1) {
    const floored = Math.floor(raw * 10 - 1e-9) / 10;
    if (floored > 0 && floored < raw) return floored;
  }
  const fine = Math.floor(raw * 100 - 1e-9) / 100;
  if (fine > 0 && fine < raw) return fine;
  return +(raw * 0.99).toPrecision(6);
}

// Auto-fill 1..3 missing dimensions from gross weight so volumetric weight
// stays strictly below gross weight under the configured divisor (default 6000).
export function fillMissingDimsFromWeight(
  pack: Partial<Record<Field, number>>,
  divisor = 6000,
): {
  pack: Partial<Record<Field, number>>;
  derived: DimKey[];
} {
  const kg = pack.kg;
  if (!(kg && kg > 0) || !(divisor > 0)) return { pack, derived: [] };
  const keys: DimKey[] = ["l", "w", "h"];
  const known = keys.filter((k) => pack[k] && pack[k]! > 0);
  const missing = keys.filter((k) => !(pack[k] && pack[k]! > 0));
  if (!missing.length) return { pack, derived: [] };

  const maxVolume = kg * divisor;
  const knownProd = known.reduce((acc, k) => acc * pack[k]!, 1);
  const remaining = maxVolume / knownProd;
  if (!(remaining > 0) || !Number.isFinite(remaining))
    return { pack, derived: [] };

  const rawSide =
    missing.length === 1
      ? remaining
      : missing.length === 2
        ? Math.sqrt(remaining)
        : Math.cbrt(remaining);
  let side = floorDim(rawSide);
  for (
    let i = 0;
    i < 8 && side > 0 && (knownProd * side ** missing.length) / divisor >= kg;
    i++
  ) {
    side = +(side * 0.99).toPrecision(6);
  }
  if (!(side > 0)) return { pack, derived: [] };

  const next = { ...pack };
  for (const k of missing) next[k] = side;
  return { pack: next, derived: missing };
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
