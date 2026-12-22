import {
  at,
  type EuDeliveryRule,
  type Rates,
  type UsDeliveryRule,
} from "../rates";
import type { Input } from "../storage/model";
import type { SizeTier } from "./package";
type Rule = Rates["delivery"][number];
const ceil = (x: number) => Math.ceil(x - 1e-9);
export const cents = (x: number) => Math.round(x * 100 + 1e-8) / 100;
type SizeRule = Pick<
  UsDeliveryRule,
  "divisor" | "small" | "large" | "bulky" | "maxGirth" | "maxLb" | "minSide"
>;
const isEuRule = (r: Rule): r is EuDeliveryRule => r.scheme === "eu";
const fmtG = (g: number) =>
  g >= 1000 ? +(g / 1000).toFixed(3) + " kg" : Math.round(g) + " g";
const fitsCm = (dims: [number, number, number], max: [number, number, number]) =>
  dims[0] <= max[0] + 1e-6 &&
  dims[1] <= max[1] + 1e-6 &&
  dims[2] <= max[2] + 1e-6;
const fitsPartialCm = (known: number[], max: [number, number, number]) =>
  known.every((v, i) => v <= max[i] + 1e-6);
export function size(
  p: Partial<Input>,
  r: SizeRule | Rule,
  allowPartial = false,
  sizeTier?: SizeTier,
) {
  if ("scheme" in r && r.scheme === "eu")
    throw Error("仅支持美国站尺寸分层");
  const hasDims = !!(p.l && p.w && p.h && Math.min(p.l, p.w, p.h) > 0);
  const hasKg = !!(p.kg && p.kg > 0);
  if ((!hasDims && !hasKg) || (!allowPartial && (!hasDims || !hasKg)))
    throw Error("缺包装长宽高或毛重");
  if (!hasDims && hasKg) {
    const wt = p.kg! / 0.45359237;
    const known = [p.l, p.w, p.h]
      .filter((x): x is number => !!(x && x > 0))
      .map((x) => x / 2.54)
      .sort((a, b) => b - a);
    const fitsKnown = (a: number[]) =>
      known.every((v, i) => v <= a[i] + 1e-9);
    // Without complete dimensions, avoid under-estimating into small standard.
    if (wt <= r.large[3] + 1e-9 && fitsKnown(r.large)) {
      return {
        name: "大标",
        lb: wt,
        row: Math.min(20, 7 + ceil(wt * 4)),
        bulky: -1,
        unitLb: wt,
        dimLb: undefined as number | undefined,
        unitKg: p.kg!,
        dimKg: undefined as number | undefined,
        divisor: r.divisor,
        chargeBy: "毛重" as "毛重" | "体积重",
        partial: "缺尺寸" as "缺尺寸" | "缺毛重" | undefined,
      };
    }
    const bulky = r.bulky.findIndex(fitsKnown);
    if (wt > r.maxLb + 1e-9 || bulky < 0)
      throw Error("超大件或超限，需手填配送费及仓储费");
    return {
      name: ["小号大件", "中号大件", "大号大件", "超大号大件"][bulky],
      lb: wt,
      row: -1,
      bulky,
      unitLb: wt,
      dimLb: undefined as number | undefined,
      unitKg: p.kg!,
      dimKg: undefined as number | undefined,
      divisor: r.divisor,
      chargeBy: "毛重" as "毛重" | "体积重",
      partial: "缺尺寸" as "缺尺寸" | "缺毛重" | undefined,
    };
  }
  const [l, w, h] = [p.l!, p.w!, p.h!]
    .map((x) => x / 2.54)
    .sort((a, b) => b - a);
  const dim = (l * w * h) / r.divisor;
  const wt = hasKg ? p.kg! / 0.45359237 : dim;
  const partial = hasKg ? undefined : ("缺毛重" as const);
  const fits = (a: number[]) =>
    l <= a[0] + 1e-9 && w <= a[1] + 1e-9 && h <= a[2] + 1e-9;
  if (
    sizeTier !== "large" &&
    fits(r.small) &&
    Math.max(wt, dim) <= r.small[3] + 1e-9
  )
    return {
      name: "小标",
      lb: wt,
      row: Math.max(0, ceil(wt * 8) - 1),
      bulky: -1,
      unitLb: hasKg ? wt : undefined,
      dimLb: dim,
      unitKg: hasKg ? p.kg! : undefined,
      dimKg: dim * 0.45359237,
      divisor: r.divisor,
      chargeBy: (hasKg ? "毛重" : "体积重") as "毛重" | "体积重",
      partial,
    };
  if (fits(r.large) && Math.max(wt, dim) <= r.large[3] + 1e-9) {
    const lb = Math.max(wt, dim);
    return {
      name: "大标",
      lb,
      row: Math.min(20, 7 + ceil(lb * 4)),
      bulky: -1,
      unitLb: hasKg ? wt : undefined,
      dimLb: dim,
      unitKg: hasKg ? p.kg! : undefined,
      dimKg: dim * 0.45359237,
      divisor: r.divisor,
      chargeBy: (!hasKg || dim > wt + 1e-6 ? "体积重" : "毛重") as
        | "毛重"
        | "体积重",
      partial,
    };
  }
  const dimBulky =
    (l * Math.max(w, r.minSide) * Math.max(h, r.minSide)) / r.divisor;
  const lb = hasKg ? Math.max(wt, dimBulky) : dimBulky;
  const bulky = r.bulky.findIndex(fits);
  if (lb > r.maxLb + 1e-9 || l + 2 * (w + h) > r.maxGirth + 1e-9 || bulky < 0)
    throw Error("超大件或超限，需手填配送费及仓储费");
  return {
    name: ["小号大件", "中号大件", "大号大件", "超大号大件"][bulky],
    lb,
    row: -1,
    bulky,
    unitLb: hasKg ? wt : undefined,
    dimLb: dimBulky,
    unitKg: hasKg ? p.kg! : undefined,
    dimKg: dimBulky * 0.45359237,
    divisor: r.divisor,
    chargeBy: (!hasKg || dimBulky > wt + 1e-6 ? "体积重" : "毛重") as
      | "毛重"
      | "体积重",
    partial,
  };
}
// Referral categories and delivery tables have independent overrides.
// Choose the delivery table first, then the applicable column within that table.
export function deliveryKind(p: Pick<Input, "cat" | "type">) {
  return p.type === "auto"
    ? p.cat === "服装配饰"
      ? "clothes"
      : "normal"
    : p.type;
}
export function feeBand(
  p: Pick<Input, "cat" | "type">,
  r: Rule,
  price: number,
) {
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    Math.abs(cents(price) - price) > 1e-8
  )
    throw Error("配送计费价须为正数且精确到分");
  if (isEuRule(r)) {
    const lowLimit = r.lowRestrictedCats.includes(p.cat)
      ? r.lowRestrictedMax
      : r.lowMax;
    if (cents(price) <= r.lowMax + 1e-9 && r.lowRestrictedCats.length && !p.cat)
      throw Error("低价资格需收费类目");
    if (!p.cat && p.type === "auto") throw Error("请选收费类目或指定配送费表");
    const restricted =
      r.lowRestrictedCats.includes(p.cat) &&
      cents(price) > r.lowRestrictedMax + 1e-9 &&
      cents(price) <= r.lowMax + 1e-9;
    const low = cents(price) <= lowLimit + 1e-9;
    const kind =
      p.type === "auto"
        ? r.selectedCats.includes(p.cat)
          ? "clothes"
          : "normal"
        : p.type;
    return { kind, column: low ? 0 : 1, low, excluded: restricted };
  }
  const below = cents(price) < r.prices[0];
  if (below && r.lowExcluded.length && !p.cat)
    throw Error("低价资格需收费类目");
  if (!p.cat && p.type === "auto") throw Error("请选收费类目或指定配送费表");
  const excluded = below && r.lowExcluded.includes(p.cat);
  const column = below && !excluded ? 0 : cents(price) <= r.prices[1] ? 1 : 2;
  return { kind: deliveryKind(p), column, low: column === 0, excluded };
}
function isEuOversize(
  p: Partial<Input>,
  r: EuDeliveryRule,
  allowPartial = false,
) {
  const hasDims = !!(p.l && p.w && p.h && Math.min(p.l, p.w, p.h) > 0);
  const hasKg = !!(p.kg && p.kg > 0);
  if (!hasDims || (!allowPartial && !hasKg))
    throw Error("缺包装长宽高或毛重");
  const dims = [p.l!, p.w!, p.h!].sort((a, b) => b - a) as [
    number,
    number,
    number,
  ];
  const dimG = ((dims[0] * dims[1] * dims[2]) / r.divisor) * 1000,
    unitG = hasKg ? p.kg! * 1000 : dimG;
  if (r.envelopes.some((e) => fitsCm(dims, e.maxCm) && unitG <= e.maxG + 1e-6))
    return false;
  if (
    r.parcels.some(
      (par) =>
        fitsCm(dims, par.maxCm) &&
        unitG <= par.maxUnitG + 1e-6 &&
        dimG <= par.maxDimG + 1e-6,
    )
  )
    return false;
  return true;
}
export type DeliveryResult = {
  name: string;
  lb: number;
  row: number;
  bulky: number;
  fee: number;
  fuel: number;
  total: number;
  kind: "normal" | "clothes" | "danger";
  column: number;
  low: boolean;
  excluded: boolean;
  nearLb: number | undefined;
  stepOz: number;
  unit?: "g";
  g?: number;
  bandLabel?: string;
  cepApplied?: boolean;
  unitKg?: number;
  dimKg?: number;
  unitLb?: number;
  dimLb?: number;
  divisor?: number;
  chargeBy?: "毛重" | "体积重";
  partial?: "缺尺寸" | "缺毛重";
};
export function delivery(
  p: Input,
  rates: Rates,
  price = cents(p.price - p.discount),
  opts?: { cep?: boolean; allowPartial?: boolean; sizeTier?: SizeTier },
): DeliveryResult {
  const r = at(rates.delivery, p.date);
  if (!r) throw Error("配送费表过期或日期未覆盖");
  const f = at(rates.fuel, p.date);
  if (!f) throw Error("附加费版本缺失");
  const band = feeBand(p, r, price);
  if (isEuRule(r)) {
    const hasDims = !!(p.l && p.w && p.h && Math.min(p.l, p.w, p.h) > 0);
    const hasKg = !!(p.kg && p.kg > 0);
    if ((!hasDims && !hasKg) || (!opts?.allowPartial && (!hasDims || !hasKg)))
      throw Error("缺包装长宽高或毛重");
    const partial =
      hasKg && !hasDims ? "缺尺寸" : hasDims && !hasKg ? "缺毛重" : undefined;
    const dims = hasDims
      ? ([p.l!, p.w!, p.h!].sort((a, b) => b - a) as [number, number, number])
      : undefined;
    const known = [p.l, p.w, p.h]
      .filter((v): v is number => !!(v && v > 0))
      .sort((a, b) => b - a);
    const dimG = dims
      ? ((dims[0] * dims[1] * dims[2]) / r.divisor) * 1000
      : undefined;
    const unitG = hasKg ? p.kg! * 1000 : dimG!;
    const girth = dims ? dims[0] + 2 * (dims[1] + dims[2]) : undefined;
    const fits = (maxCm: [number, number, number]) =>
      dims ? fitsCm(dims, maxCm) : fitsPartialCm(known, maxCm);
    let name = "",
      fee = 0,
      chargeG = unitG,
      bandLabel = "",
      bulky = -1,
      usedLow = false,
      isSpecial = false,
      usedVol = !hasKg;

    const allowEnvelope = !opts?.sizeTier || opts.sizeTier === "envelope";
    const allowSmallParcel = opts?.sizeTier !== "large";
    const env =
      dims && allowEnvelope
        ? r.envelopes.find((e) => fitsCm(dims, e.maxCm) && unitG <= e.maxG + 1e-6)
        : undefined;
    if (env) {
      name = env.name;
      usedLow = band.low;
      fee = usedLow ? env.lowFee : env.fee;
      chargeG = unitG;
      bandLabel = "≤" + fmtG(env.maxG);
    } else if (
      allowSmallParcel &&
      band.low &&
      r.lowParcels.some((lp) => fits(lp.maxCm) && unitG <= lp.maxG + 1e-6)
    ) {
      const lp = r.lowParcels.find(
        (x) => fits(x.maxCm) && unitG <= x.maxG + 1e-6,
      )!;
      name = lp.name;
      usedLow = true;
      fee = lp.fee;
      chargeG = unitG;
      bandLabel = "≤" + fmtG(lp.maxG);
    } else {
      const isApparel = p.type === "clothes" || p.cat === "服装配饰";
      const isSelected =
        p.type === "clothes" ||
        (p.type === "auto" && r.selectedCats.includes(p.cat));
      const selList =
        r.peak && isApparel && r.apparelParcels
          ? r.apparelParcels
          : r.selectedParcels;
      const sel = isSelected
        ? selList.find(
            (sp) =>
              (allowSmallParcel || !sp.name.includes("小包裹")) &&
              fits(sp.maxCm) &&
              unitG <= sp.maxUnitG + 1e-6,
          )
        : undefined;
      if (sel) {
        const steps = Math.max(0, ceil((unitG - 100) / 100));
        name = sel.name;
        fee = sel.baseFee + steps * sel.stepFee;
        chargeG = unitG;
        const upper = 100 + steps * 100;
        bandLabel =
          steps === 0
            ? "≤100 g"
            : ">" + fmtG(upper - 100) + " 至 " + fmtG(upper);
      } else {
        const par = r.parcels.find(
          (x, idx) =>
            (allowSmallParcel || idx > 0) &&
            fits(x.maxCm) &&
            unitG <= x.maxUnitG + 1e-6 &&
            (dimG === undefined || dimG <= x.maxDimG + 1e-6),
        );
        if (par) {
          usedVol = !hasKg || (dimG !== undefined && dimG > unitG + 1e-6);
          chargeG = dimG !== undefined ? Math.max(unitG, dimG) : unitG;
          const idx = par.tiers.findIndex(([g]) => chargeG <= g + 1e-6);
          const chosen = idx >= 0 ? idx : par.tiers.length - 1;
          const [upper, tierFee] = par.tiers[chosen];
          const prev = chosen > 0 ? par.tiers[chosen - 1][0] : 0;
          name = par.name;
          fee = tierFee;
          bandLabel =
            prev > 0 ? ">" + fmtG(prev) + " 至 " + fmtG(upper) : "≤" + fmtG(upper);
        } else {
          const longest = dims ? dims[0] : (known[0] ?? 0);
          const specialCond =
            unitG > 31500 + 1e-6 ||
            longest > 175 + 1e-6 ||
            (girth !== undefined && girth > 360 + 1e-6);
          const idx = specialCond
            ? r.oversize.findIndex((o) => o.special)
            : r.oversize.findIndex((o) => {
                if (o.special) return false;
                const dimOk = o.maxCm
                  ? fits(o.maxCm)
                  : longest <= (o.maxLongest ?? 175) + 1e-6 &&
                    (girth === undefined || girth <= (o.maxGirth ?? 360) + 1e-6);
                const wtOk =
                  (o.minUnitG === undefined || unitG > o.minUnitG + 1e-6) &&
                  unitG <= o.maxUnitG + 1e-6;
                const volOk =
                  dimG === undefined ||
                  o.maxDimG === undefined ||
                  dimG <= o.maxDimG + 1e-6;
                return dimOk && wtOk && volOk;
              });
          const ov =
            idx >= 0
              ? r.oversize[idx]
              : r.oversize.find((o) => o.special);
          if (!ov) throw Error("超大件或超限，需手填配送费及仓储费");
          bulky = idx >= 0 ? idx : r.oversize.indexOf(ov);
          name = ov.name;
          if (ov.special) {
            isSpecial = true;
            chargeG = unitG;
            const tier = ov.specialTiers?.find(([g]) => unitG <= g + 1e-6);
            if (tier) {
              fee = tier[1];
              bandLabel = "≤" + fmtG(tier[0]);
            } else {
              const extraKg = Math.max(0, ceil((unitG - ov.baseG) / 1000));
              fee = ov.baseFee + extraKg * ov.perKg;
              bandLabel = ">" + fmtG(ov.baseG) + " (+" + extraKg + " kg)";
            }
          } else {
            usedVol = !hasKg || (dimG !== undefined && dimG > unitG + 1e-6);
            chargeG = dimG !== undefined ? Math.max(unitG, dimG) : unitG;
            const extraKg = Math.max(0, ceil((chargeG - ov.baseG) / 1000));
            fee = ov.baseFee + extraKg * ov.perKg;
            bandLabel =
              extraKg === 0
                ? "≤" + fmtG(ov.baseG)
                : ">" + fmtG(ov.baseG) + " (+" + extraKg + " kg)";
          }
        }
      }
    }
    const cepApplied = !!(opts?.cep && r.cepDiscount > 0 && !isSpecial);
    if (cepApplied) fee = Math.max(0, fee - r.cepDiscount);
    if (p.type === "danger" && r.dangerAdd > 0) fee += r.dangerAdd;
    const fuel = cents((fee * f.percent) / 100);
    return {
      name,
      lb: chargeG / 453.59237,
      row: -1,
      bulky,
      fee: cents(fee),
      fuel,
      total: cents(fee + fuel),
      kind: band.kind,
      column: usedLow ? 0 : 1,
      low: usedLow,
      excluded: band.excluded,
      nearLb: undefined,
      stepOz: 0,
      unit: "g",
      g: chargeG,
      bandLabel,
      cepApplied,
      unitKg: hasKg ? p.kg! : undefined,
      dimKg: dimG !== undefined ? dimG / 1000 : undefined,
      divisor: r.divisor,
      chargeBy: usedVol ? "体积重" : "毛重",
      partial,
    };
  }
  const s = size(p, r, opts?.allowPartial, opts?.sizeTier),
    t = r[band.kind],
    i = band.column;
  const step = s.bulky >= 0 ? 16 : s.row === 20 ? t.stepOz : s.row < 8 ? 2 : 4;
  const oz = s.lb * 16,
    nearest = Math.round(oz / step) * step;
  // Informational only. Keep the full precision of the actual charge.
  const nearLb =
    nearest > 0 &&
    Math.abs(oz - nearest) > 1e-7 &&
    Math.abs(oz - nearest) <= 0.16 + 1e-9
      ? nearest / 16
      : undefined;
  let fee: number;
  if (s.bulky < 0)
    fee =
      t.standard[s.row][i] +
      (s.row === 20 ? ceil(((s.lb - 3) * 16) / t.stepOz) * t.increment : 0);
  else {
    const [start, inc] = t.bulky[s.bulky][i];
    fee = start + Math.max(0, ceil(s.lb) - 1) * inc;
  }
  const fuel = cents((fee * f.percent) / 100);
  return {
    ...s,
    fee: cents(fee),
    fuel,
    total: cents(fee + fuel),
    ...band,
    nearLb,
    stepOz: step,
  };
}
export function commission(
  total: number,
  cat: string,
  rates: Rates,
  date: string,
) {
  const r = at(rates.referral, date);
  if (!r) throw Error("佣金表过期");
  const c = Object.hasOwn(r.cats, cat) ? r.cats[cat] : undefined;
  if (!c) throw Error("请选收费类目或填佣金");
  let sum = 0,
    prev = 0;
  for (const [end, percent] of c.bands) {
    if (c.mode === "whole") {
      if (total <= end) return cents(Math.max(c.min, (total * percent) / 100));
    } else {
      sum += (Math.max(0, Math.min(end, total) - prev) * percent) / 100;
      prev = end;
    }
  }
  if (c.tail && total > c.tail[0]) {
    const [threshold, tailPct] = c.tail;
    const basePart =
      c.mode === "whole"
        ? (threshold * c.percent) / 100
        : sum + (Math.max(0, threshold - prev) * c.percent) / 100;
    return cents(
      Math.max(c.min, basePart + ((total - threshold) * tailPct) / 100),
    );
  }
  return cents(
    Math.max(c.min, sum + (Math.max(0, total - prev) * c.percent) / 100),
  );
}
// The sale date is exclusive. Each previous inventory day uses its own calendar month.
export function storage(
  p: Input,
  rates: Rates,
  days: number,
  util: number,
  opts?: { allowPartial?: boolean; sizeTier?: SizeTier },
) {
  if (!days)
    return {
      cost: 0,
      versions: ["0 天"],
      partial: undefined as "缺尺寸" | "缺毛重" | undefined,
    };
  const hasDims = !!(p.l && p.w && p.h && Math.min(p.l, p.w, p.h) > 0);
  const hasKg = !!(p.kg && p.kg > 0);
  if (!hasDims) {
    if (opts?.allowPartial && hasKg)
      return {
        cost: 0,
        versions: ["缺尺寸暂按 0"],
        partial: "缺尺寸" as const,
      };
    throw Error("仓储需包装规格或手填");
  }
  if (!hasKg && !opts?.allowPartial) throw Error("仓储需包装规格或手填");
  const cuFt = (p.l! * p.w! * p.h!) / 30.48 ** 3,
    cbm = (p.l! * p.w! * p.h!) / 1e6,
    end = Date.parse(p.date);
  let cost = 0;
  const versions = new Set<string>(),
    sizes = new Map<Rule | SizeRule, number>();
  for (let age = 1; age <= days; age++) {
    const d = new Date(end - (days - age + 1) * 86400000),
      day = d.toISOString().slice(0, 10);
    const r = at(rates.storage, day),
      rule = rates.storageSize
        ? at(rates.storageSize, day)
        : at(rates.delivery, day);
    if (!rule) throw Error("仓储尺寸规则未覆盖 " + day);
    if (!r) throw Error("仓储期间费表未覆盖 " + day);
    if (!sizes.has(rule)) {
      const over =
        "scheme" in rule && rule.scheme === "eu"
          ? isEuOversize(p, rule, opts?.allowPartial)
          : size(p, rule as SizeRule, opts?.allowPartial, opts?.sizeTier).bulky >= 0;
      sizes.set(rule, over ? 1 : 0);
    }
    const i = sizes.get(rule)!,
      vol = r.volumeUnit === "m3" ? cbm : cuFt,
      peak = d.getUTCMonth() >= 9;
    const count = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    versions.add(r.from + (r.unified ? " 统一" : " 旧制"));
    let base: number;
    if (p.type === "danger" && r.dangerRate) {
      base = r.dangerRate[i + (peak ? 2 : 0)];
    } else if (
      i === 0 &&
      p.type !== "danger" &&
      r.fashionBase !== undefined &&
      r.fashion.includes(p.cat)
    ) {
      base = r.fashionBase + (peak ? (r.fashionPeak ?? 0) : 0);
    } else {
      base =
        r.base[i] +
        (peak ? r.peak[i] : 0) +
        (p.type === "danger"
          ? r.danger[i + (peak ? 2 : 0)]
          : !r.unified && age > 30
            ? util
            : 0);
    }
    cost += (base * vol) / count;
    if (!r.unified && d.getUTCDate() !== 15) continue;
    const band = r.age.findLast((b) => age >= b[0]);
    if (band) {
      if (!p.cat && band[1] !== band[3]) throw Error("长库龄需确认收费类目");
      cost +=
        Math.max(vol * band[r.fashion.includes(p.cat) ? 3 : 1], band[2]) /
        (r.unified ? count : 1);
    }
  }
  return {
    cost,
    versions: [...versions],
    partial: (hasKg ? undefined : "缺毛重") as "缺尺寸" | "缺毛重" | undefined,
  };
}

export function placementEstimate(
  p: Partial<Input>,
  r: Rates,
  opts?: { allowPartial?: boolean; sizeTier?: SizeTier },
) {
  if (!p.date) return;
  const rates = at(r.placement, p.date),
    def = at(r.delivery, p.date);
  if (!rates || !def || isEuRule(def)) return;
  try {
    const tier = size(p, def, opts?.allowPartial, opts?.sizeTier);
    if (tier.bulky >= 0) return;
    return (tier.row < 8 ? rates.small : rates.large).find(
      ([lb]) => tier.lb <= lb + 1e-9,
    )?.[2];
  } catch {
    return;
  }
}

// Use exactly the same row / rounding as delivery, including the stepped tiers.
export function weightBand(d: DeliveryResult) {
  if (d.unit === "g") {
    return {
      lowerOz: 0,
      upperOz: 0,
      label: d.bandLabel ?? fmtG(d.g ?? d.lb * 453.59237),
    };
  }
  const step = d.stepOz;
  const start = d.row === 20 ? 48 : 0;
  const count =
    d.row < 0 || d.row === 20
      ? Math.max(1, ceil((d.lb * 16 - start) / step))
      : d.row < 8
        ? d.row + 1
        : d.row - 7;
  const upper = start + count * step,
    lower = upper - step;
  const unit = upper <= 16 && d.bulky < 0 ? "oz" : "lb";
  const scale = unit === "oz" ? 1 : 16;
  const fmt = (v: number) => +(v / scale).toFixed(6);
  return {
    lowerOz: lower,
    upperOz: upper,
    label:
      (lower > 0 ? ">" + fmt(lower) + " 至 " : "≤") + fmt(upper) + " " + unit,
  };
}

// Split a season when its surcharge changes. Each row is an independent
// read-only estimate. Missing dates/fees must stay visible as unavailable.
export function seasonalFees(
  p: Input | undefined,
  rates: Rates,
  date: string,
  opts?: { cep?: boolean; allowPartial?: boolean; sizeTier?: SizeTier },
) {
  return rates.delivery.flatMap((rule) => {
    const boundaries = new Set([rule.from]);
    for (const fuel of rates.fuel) {
      if (fuel.from > rule.from && fuel.from <= rule.to)
        boundaries.add(fuel.from);
      if (fuel.to >= rule.from && fuel.to < rule.to)
        boundaries.add(
          new Date(Date.parse(fuel.to) + 86400000).toISOString().slice(0, 10),
        );
    }
    const starts = [...boundaries].sort();
    return starts.map((from, i) => {
      const to = starts[i + 1]
        ? new Date(Date.parse(starts[i + 1]) - 86400000)
            .toISOString()
            .slice(0, 10)
        : rule.to;
      const selected = date >= from && date <= to;
      let fee: DeliveryResult | undefined;
      let reason = "请补充商品参数";
      if (p) {
        try {
          fee = delivery(
            { ...p, date: selected ? date : from },
            rates,
            undefined,
            opts,
          );
        } catch (e) {
          reason = (e as Error).message;
        }
      }
      return {
        period: rule.from,
        from,
        to,
        peak: rule.peak,
        selected,
        fee,
        reason: fee ? undefined : reason,
      };
    });
  });
}
