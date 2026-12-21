import { at, type Rates } from "../rates";
import type { Input } from "../storage/model";
type Rule = Rates["delivery"][number];
const ceil = (x: number) => Math.ceil(x - 1e-9);
export const cents = (x: number) => Math.round(x * 100 + 1e-8) / 100;
type SizeRule = Pick<
  Rule,
  "divisor" | "small" | "large" | "bulky" | "maxGirth" | "maxLb" | "minSide"
>;
export function size(p: Partial<Input>, r: SizeRule) {
  if (!p.kg || !p.l || !p.w || !p.h || Math.min(p.kg, p.l, p.w, p.h) <= 0)
    throw Error("缺包装长宽高或毛重");
  const [l, w, h] = [p.l, p.w, p.h].map((x) => x / 2.54).sort((a, b) => b - a);
  const wt = p.kg / 0.45359237,
    dim = (l * w * h) / r.divisor;
  const fits = (a: number[]) =>
    l <= a[0] + 1e-9 && w <= a[1] + 1e-9 && h <= a[2] + 1e-9;
  if (fits(r.small) && Math.max(wt, dim) <= r.small[3] + 1e-9)
    return {
      name: "小标",
      lb: wt,
      row: Math.max(0, ceil(wt * 8) - 1),
      bulky: -1,
    };
  if (fits(r.large) && Math.max(wt, dim) <= r.large[3] + 1e-9) {
    const lb = Math.max(wt, dim);
    return { name: "大标", lb, row: Math.min(20, 7 + ceil(lb * 4)), bulky: -1 };
  }
  const lb = Math.max(
    wt,
    (l * Math.max(w, r.minSide) * Math.max(h, r.minSide)) / r.divisor,
  );
  const bulky = r.bulky.findIndex(fits);
  if (lb > r.maxLb + 1e-9 || l + 2 * (w + h) > r.maxGirth + 1e-9 || bulky < 0)
    throw Error("超大件或超限，需手填配送费及仓储费");
  return {
    name: ["小号大件", "中号大件", "大号大件", "超大号大件"][bulky],
    lb,
    row: -1,
    bulky,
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
    throw Error("配送计费价须为正数且精确到美分");
  const below = cents(price) < r.prices[0];
  if (below && r.lowExcluded.length && !p.cat)
    throw Error("低价资格需收费类目");
  if (!p.cat && p.type === "auto") throw Error("请选收费类目或指定配送费表");
  const excluded = below && r.lowExcluded.includes(p.cat);
  const column = below && !excluded ? 0 : cents(price) <= r.prices[1] ? 1 : 2;
  return { kind: deliveryKind(p), column, low: column === 0, excluded };
}
export function delivery(
  p: Input,
  rates: Rates,
  price = cents(p.price - p.discount),
) {
  const r = at(rates.delivery, p.date);
  if (!r) throw Error("配送费表过期或日期未覆盖");
  const band = feeBand(p, r, price);
  const s = size(p, r),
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
  const f = at(rates.fuel, p.date);
  if (!f) throw Error("附加费版本缺失");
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
  return cents(
    Math.max(c.min, sum + (Math.max(0, total - prev) * c.percent) / 100),
  );
}
// The sale date is exclusive. Each previous inventory day uses its own calendar month.
export function storage(p: Input, rates: Rates, days: number, util: number) {
  if (!days) return { cost: 0, versions: ["0 天"] };
  if (!p.l || !p.w || !p.h || !p.kg) throw Error("仓储需包装规格或手填");
  const cu = (p.l * p.w * p.h) / 30.48 ** 3,
    end = Date.parse(p.date);
  let cost = 0;
  const versions = new Set<string>(),
    sizes = new Map<SizeRule, number>();
  for (let age = 1; age <= days; age++) {
    const d = new Date(end - (days - age + 1) * 86400000),
      day = d.toISOString().slice(0, 10);
    const r = at(rates.storage, day),
      rule = rates.storageSize
        ? at(rates.storageSize, day)
        : at(rates.delivery, day);
    if (!rule) throw Error("仓储尺寸规则未覆盖 " + day);
    if (!r) throw Error("仓储期间费表未覆盖 " + day);
    if (!sizes.has(rule)) sizes.set(rule, size(p, rule).bulky < 0 ? 0 : 1);
    const i = sizes.get(rule)!,
      peak = d.getUTCMonth() >= 9;
    const count = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    versions.add(r.from + (r.unified ? " 统一" : " 旧制"));
    const base =
      r.base[i] +
      (peak ? r.peak[i] : 0) +
      (p.type === "danger"
        ? r.danger[i + (peak ? 2 : 0)]
        : !r.unified && age > 30
          ? util
          : 0);
    cost += (base * cu) / count;
    if (!r.unified && d.getUTCDate() !== 15) continue;
    const band = r.age.findLast((b) => age >= b[0]);
    if (band) {
      if (!p.cat && band[1] !== band[3]) throw Error("长库龄需确认收费类目");
      cost +=
        Math.max(cu * band[r.fashion.includes(p.cat) ? 3 : 1], band[2]) /
        (r.unified ? count : 1);
    }
  }
  return { cost, versions: [...versions] };
}

export function placementEstimate(p: Partial<Input>, r: Rates) {
  if (!p.date) return;
  const rates = at(r.placement, p.date),
    def = at(r.delivery, p.date);
  if (!rates || !def) return;
  try {
    const tier = size(p, def);
    if (tier.bulky >= 0) return;
    return (tier.row < 8 ? rates.small : rates.large).find(
      ([lb]) => tier.lb <= lb + 1e-9,
    )?.[2];
  } catch {
    return;
  }
}

// Use exactly the same row / rounding as delivery, including the stepped tiers.
export function weightBand(d: ReturnType<typeof delivery>) {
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
export function seasonalFees(p: Input | undefined, rates: Rates, date: string) {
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
      let fee: ReturnType<typeof delivery> | undefined;
      let reason = "请补充商品参数";
      if (p) {
        try {
          fee = delivery({ ...p, date: selected ? date : from }, rates);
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
