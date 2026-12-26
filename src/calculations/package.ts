import type { Input, Settings } from "../storage/model";
import type { Rates } from "../rates";

const itemFields = {
  l: "iteml",
  w: "itemw",
  h: "itemh",
  kg: "itemKg",
} as const;
type Field = keyof typeof itemFields;
type Specs = Partial<Record<Field | (typeof itemFields)[Field], number>>;
type DeliveryRule = Rates["delivery"][number];

// Before 1.0.2 installing this machine's freight rates also saved false,
// with no signal differentiating that default from an explicit decision.
export function autoEstimateEnabled(s: Settings) {
  return s.estimatePreferenceSet ? s.allowItemEstimate !== false : true;
}

export type DimKey = "l" | "w" | "h";
export type SizeTier = "envelope" | "small" | "large";

export type SizeTierOption = {
  id: SizeTier;
  label: string;
  sublabel: string;
  maxCm: [number, number, number];
  maxKg: number;
  limitText: string;
  disabled: boolean;
  reason?: string;
};

function fitsKnownCm(knownDesc: number[], maxCm: [number, number, number]) {
  return knownDesc.every((v, i) => v <= maxCm[i] + 1e-6);
}

export function getSizeTierOptions(
  pack: Partial<Record<Field, number>>,
  rule?: DeliveryRule,
): SizeTierOption[] {
  if (!rule) return [];
  const kg = pack.kg && pack.kg > 0 ? pack.kg : 0;
  const known = (["l", "w", "h"] as const)
    .map((k) => pack[k])
    .filter((v): v is number => !!(v && v > 0))
    .sort((a, b) => b - a);
  const check = (
    maxCm: [number, number, number],
    maxKg: number,
    name: string,
    limitText: string,
  ) => {
    if (kg > maxKg + 1e-6)
      return {
        disabled: true,
        reason: `毛重超出${name}上限（≤${maxKg >= 1 ? +maxKg.toFixed(2) + " kg" : Math.round(maxKg * 1000) + " g"}）`,
      };
    if (!fitsKnownCm(known, maxCm))
      return {
        disabled: true,
        reason: `已知边超出${name}尺寸上限（≤${limitText}）`,
      };
    return { disabled: false as const };
  };

  if (rule.scheme === "eu") {
    const envMaxCm: [number, number, number] = [
      Math.max(...rule.envelopes.map((e) => e.maxCm[0])),
      Math.max(...rule.envelopes.map((e) => e.maxCm[1])),
      Math.max(...rule.envelopes.map((e) => e.maxCm[2])),
    ];
    const envMaxKg = Math.max(...rule.envelopes.map((e) => e.maxG)) / 1000;
    const envFitsAny = rule.envelopes.some(
      (e) => fitsKnownCm(known, e.maxCm) && kg <= e.maxG / 1000 + 1e-6,
    );
    const envLimit = `${envMaxCm.join("×")} cm`;
    const envCheck = envFitsAny
      ? { disabled: false as const }
      : check(envMaxCm, envMaxKg, "信封标准", envLimit);

    const smallPar = rule.parcels[0];
    const largePar = rule.parcels[1] ?? rule.parcels[0];
    const smallLimit = `${smallPar.maxCm.join("×")} cm`;
    const largeLimit = `${largePar.maxCm.join("×")} cm`;
    const smallCheck = check(
      smallPar.maxCm,
      smallPar.maxUnitG / 1000,
      "标准小号（小包裹）",
      smallLimit,
    );
    const largeCheck = check(
      largePar.maxCm,
      largePar.maxUnitG / 1000,
      "标准大号（标准包裹）",
      largeLimit,
    );
    return [
      {
        id: "envelope",
        label: "信封标准",
        sublabel: "信封",
        maxCm: envMaxCm,
        maxKg: envMaxKg,
        limitText: `${envLimit} / ${Math.round(envMaxKg * 1000)}g`,
        ...envCheck,
      },
      {
        id: "small",
        label: "标准小号",
        sublabel: "小包裹",
        maxCm: smallPar.maxCm,
        maxKg: smallPar.maxUnitG / 1000,
        limitText: `${smallLimit} / ${+(smallPar.maxUnitG / 1000).toFixed(1)}kg`,
        ...smallCheck,
      },
      {
        id: "large",
        label: "标准大号",
        sublabel: "标准包裹",
        maxCm: largePar.maxCm,
        maxKg: largePar.maxUnitG / 1000,
        limitText: `${largeLimit} / ${+(largePar.maxUnitG / 1000).toFixed(1)}kg`,
        ...largeCheck,
      },
    ];
  }

  const smallCm: [number, number, number] = [
    rule.small[0] * 2.54,
    rule.small[1] * 2.54,
    rule.small[2] * 2.54,
  ];
  const smallKg = rule.small[3] * 0.45359237;
  const largeCm: [number, number, number] = [
    rule.large[0] * 2.54,
    rule.large[1] * 2.54,
    rule.large[2] * 2.54,
  ];
  const largeKg = rule.large[3] * 0.45359237;
  const smallLimit = `${rule.small.slice(0, 3).join("×")} in`;
  const largeLimit = `${rule.large.slice(0, 3).join("×")} in`;
  return [
    {
      id: "small",
      label: "标准小号",
      sublabel: "小标",
      maxCm: smallCm,
      maxKg: smallKg,
      limitText: `${smallLimit} / ${rule.small[3]} lb`,
      ...check(smallCm, smallKg, "标准小号（小标）", smallLimit),
    },
    {
      id: "large",
      label: "标准大号",
      sublabel: "大标",
      maxCm: largeCm,
      maxKg: largeKg,
      limitText: `${largeLimit} / ${rule.large[3]} lb`,
      ...check(largeCm, largeKg, "标准大号（大标）", largeLimit),
    },
  ];
}

// Never default estimated dimensions to EU/UK Envelope or US Small Standard.
export function resolveEstimatedTier(
  options: SizeTierOption[],
  preferred: SizeTier | undefined,
  rule?: DeliveryRule,
): SizeTier | undefined {
  if (!options.length) return undefined;
  if (preferred) {
    const picked = options.find((o) => o.id === preferred && !o.disabled);
    if (picked) return picked.id;
  }
  const order: SizeTier[] =
    rule?.scheme === "eu" ? ["small", "large"] : ["large"];
  for (const id of order) {
    const match = options.find((o) => o.id === id && !o.disabled);
    if (match) return match.id;
  }
  return undefined;
}

export const MIN_DERIVED_SIDE = 1.5;
export const MAX_DERIVED_SIDE = 60;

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

function floorBound(bound: number): number {
  if (!(bound > 0) || !Number.isFinite(bound)) return 0;
  return bound >= 1
    ? Math.floor(bound * 10 + 1e-9) / 10
    : Math.floor(bound * 100 + 1e-9) / 100;
}

function capSide(raw: number, bound?: number): number {
  const hi = Math.min(bound ?? MAX_DERIVED_SIDE, MAX_DERIVED_SIDE);
  const val = raw >= hi - 1e-9 ? floorBound(hi) : floorDim(raw);
  return Math.max(MIN_DERIVED_SIDE, Math.min(val, floorBound(hi)));
}

function remainingSlots(
  knownDesc: number[],
  maxCm?: [number, number, number],
): number[] | undefined {
  if (!maxCm) return undefined;
  const [m0, m1, m2] = maxCm;
  if (knownDesc.length === 0) return [m0, m1, m2];
  if (knownDesc.length === 1) {
    const k0 = knownDesc[0];
    if (k0 <= m2 + 1e-6) return [m0, m1];
    if (k0 <= m1 + 1e-6) return [m0, m2];
    if (k0 <= m0 + 1e-6) return [m1, m2];
    return undefined;
  }
  if (knownDesc.length === 2) {
    const [k0, k1] = knownDesc;
    if (k0 <= m1 + 1e-6 && k1 <= m2 + 1e-6) return [m0];
    if (k0 <= m0 + 1e-6 && k1 <= m2 + 1e-6) return [m1];
    if (k0 <= m0 + 1e-6 && k1 <= m1 + 1e-6) return [m2];
    return undefined;
  }
  return undefined;
}

// Auto-fill 1..3 missing dimensions from gross weight so volumetric weight
// stays strictly below gross weight while maximizing volume within maxCm.
export function fillMissingDimsFromWeight(
  pack: Partial<Record<Field, number>>,
  divisor = 6000,
  maxCm?: [number, number, number],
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
  const knownVals = known.map((k) => pack[k]!).sort((a, b) => b - a);
  const knownProd = knownVals.reduce((acc, v) => acc * v, 1);
  const remaining = maxVolume / knownProd;
  if (!(remaining > 0) || !Number.isFinite(remaining))
    return { pack, derived: [] };

  const slots = remainingSlots(knownVals, maxCm);
  let sides: number[] = [];
  if (missing.length === 1) {
    sides = [capSide(remaining, slots?.[0])];
  } else if (missing.length === 2) {
    const s1 = capSide(Math.sqrt(remaining), slots?.[1]);
    if (!(s1 > 0)) return { pack, derived: [] };
    const s0 = capSide(remaining / s1, slots?.[0]);
    sides = [s0, s1];
  } else {
    const d2 = capSide(Math.cbrt(remaining), slots?.[2]);
    if (!(d2 > 0)) return { pack, derived: [] };
    const d1 = capSide(Math.sqrt(remaining / d2), slots?.[1]);
    if (!(d1 > 0)) return { pack, derived: [] };
    const d0 = capSide(remaining / (d2 * d1), slots?.[0]);
    sides = [d0, d1, d2];
  }

  if (sides.some((v) => !(v > 0))) return { pack, derived: [] };

  // Guarantee strict vol/divisor < kg while never dropping any derived side below MIN_DERIVED_SIDE.
  for (let i = 0; i < 12; i++) {
    const prod = knownProd * sides.reduce((a, b) => a * b, 1);
    if (prod / divisor < kg - 1e-12) break;
    let maxIdx = -1;
    for (let idx = 0; idx < sides.length; idx++) {
      if (
        sides[idx] > MIN_DERIVED_SIDE + 1e-9 &&
        (maxIdx < 0 || sides[idx] > sides[maxIdx])
      ) {
        maxIdx = idx;
      }
    }
    if (maxIdx < 0) break;
    const cur = sides[maxIdx];
    const next =
      cur >= 1.6
        ? +(Math.floor(cur * 10 - 1e-9) / 10 - 0.1).toFixed(1)
        : MIN_DERIVED_SIDE;
    sides[maxIdx] = Math.max(
      MIN_DERIVED_SIDE,
      next > 0 && next < cur ? next : +(cur * 0.99).toPrecision(6),
    );
  }
  if (sides.some((v) => !(v > 0))) return { pack, derived: [] };

  const next = { ...pack };
  missing.forEach((k, idx) => {
    next[k] = sides[idx];
  });
  return { pack: next, derived: missing };
}

// Resolve the four inputs once for freight, placement, FBA, storage and profit.
// Never persist estimates as packaging or let them mask a later package reading.
export function resolvePack(
  specs: Specs,
  patch: Partial<Input>,
  enabled: boolean,
  conflicts: readonly Field[] = [],
) {
  const allow = patch.itemEstimate ?? enabled;
  const pack: Partial<Record<Field, number>> = {};
  const approx: Field[] = [];
  const missing: Field[] = [];
  const available: Field[] = [];
  for (const k of Object.keys(itemFields) as Field[]) {
    const savedEstimate = patch.approx?.includes(k);
    const manual = savedEstimate ? undefined : patch[k];
    if (conflicts.includes(k) && manual === undefined) {
      missing.push(k);
      continue;
    }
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
