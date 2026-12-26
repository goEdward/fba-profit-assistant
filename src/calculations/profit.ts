import { at, MARKETS, ratesMarket, type Rates } from "../rates";
import {
  inputSchema,
  type Input,
  type Settings,
  type Route,
} from "../storage/model";
import {
  commission,
  delivery,
  storage,
  cents,
  placementEstimate,
} from "./fees";
import { freight } from "./freight";
import type { SizeTier } from "./package";
export const exchange = (usd: number, rate: number) => {
  if (!(rate > 0) || !Number.isFinite(rate) || !Number.isFinite(usd))
    throw Error("汇率或金额无效");
  return usd * rate;
};
export function forward(
  revenue: number,
  fixed: number,
  cost: number,
  factor = 0,
) {
  if (
    !(revenue > 0) ||
    [fixed, cost, factor].some((n) => n < 0 || !Number.isFinite(n)) ||
    !Number.isFinite(revenue)
  )
    throw Error("收支参数无效");
  const total = fixed + cost * (1 + factor),
    profit = revenue - total;
  return {
    profit,
    total,
    margin: (profit / revenue) * 100,
    roi: total ? (profit / total) * 100 : undefined,
  };
}
export function reverse(
  revenue: number,
  fixed: number,
  target: number,
  factor = 0,
) {
  if (!(target >= 0 && target < 100)) throw Error("目标应在 0 至 100% 之间");
  forward(revenue, fixed, 0, factor);
  let result =
    Math.floor(
      ((revenue * (1 - target / 100) - fixed) / (1 + factor)) * 100 + 1e-8,
    ) / 100;
  if (
    result >= 0 &&
    forward(revenue, fixed, result, factor).margin + 1e-10 < target
  )
    result = cents(result - 0.01);
  return result;
}
export function platform(
  p: Input,
  s: Settings,
  r: Rates,
  opts?: { allowPartial?: boolean; sizeTier?: SizeTier },
) {
  const stock =
    p.storage === undefined
      ? storage(p, r, s.days, s.util, opts)
      : { cost: p.storage, versions: ["手填总额"], partial: undefined };
  const market = ratesMarket(r);
  const placement = MARKETS[market].hasPlacement
    ? (p.placement ?? s.placement ?? placementEstimate(p, r, opts))
    : (p.placement ?? s.placement ?? 0);
  if (placement === undefined) throw Error("缺单件入库配置费，无费用请填 0");
  return { stock, placement };
}
export function taxRates(s: Settings, rates: Rates, itemVat?: number) {
  const market = MARKETS[ratesMarket(rates)];
  return {
    vatRate: itemVat ?? s.vat ?? market.defaultVat,
    dsfRate: s.dsf ?? market.defaultDsf,
  };
}
export function quote(
  p: Input,
  s: Settings,
  r: Rates,
  route: Route,
  fx: number,
  opts?: { allowPartial?: boolean; sizeTier?: SizeTier },
) {
  if (!inputSchema.safeParse(p).success || p.discount >= p.price)
    throw Error("检查售价、日期、折扣和包装参数");
  const { stock, placement } = platform(p, s, r, opts);
  const manual = p.unitFreight?.[route.id];
  const ship =
    typeof manual === "number"
      ? { cost: manual, basis: "手填含附加" }
      : freight(route, p, opts);
  const duty = route.dutyIncluded ? 0 : p.duty / 100;
  const damage = (s.returns * s.writeoff) / 10000;
  const factor = duty + damage;
  const cn =
    p.pack +
    p.prep +
    (route.clearIncluded ? 0 : p.clear) +
    p.other +
    ship.cost +
    (s.returns / 100) * s.loss;
  const us = stock.cost + placement + p.platform + p.coupon + p.marketing;
  const { vatRate, dsfRate } = taxRates(s, r, p.vat);
  const deliveryOpts =
    s.cep || opts?.allowPartial || opts?.sizeTier
      ? {
          cep: !!s.cep,
          allowPartial: !!opts?.allowPartial,
          sizeTier: opts?.sizeTier,
        }
      : undefined;
  const priceSensitive = (price: number) => {
    const net = cents(price - p.discount + p.shipping);
    const vatCost = vatRate > 0 ? (net * vatRate) / (100 + vatRate) : 0;
    const referral = p.commission ?? commission(net, p.cat, r, p.date);
    const dispatch =
      p.fba === undefined
        ? delivery(p, r, cents(price - p.discount), deliveryOpts)
        : undefined;
    const fba = p.fba ?? dispatch!.total;
    const dsfCost = dsfRate > 0 ? ((referral + fba) * dsfRate) / 100 : 0;
    const ads = p.adUnit ?? (net * s.ad) / 100;
    const revenue = exchange(net, fx),
      fixed = cn + (us + referral + fba + dsfCost + vatCost + ads) * fx;
    return {
      net,
      referral,
      dispatch,
      fba,
      dsfCost,
      vatCost,
      vatRate,
      dsfRate,
      ads,
      revenue,
      fixed,
    };
  };
  const a = priceSensitive(p.price);
  const cap = (goal: number) => reverse(a.revenue, a.fixed, goal, factor);
  const actual =
    p.buy === undefined
      ? undefined
      : forward(a.revenue, a.fixed, p.buy, factor);
  // Preview both sides of a price boundary without changing any saved inputs.
  function atItemPrice(effectivePrice: number, goal: number) {
    if (
      !Number.isFinite(effectivePrice) ||
      effectivePrice <= 0 ||
      Math.abs(cents(effectivePrice) - effectivePrice) > 1e-8
    )
      throw Error("折后价无效");
    const v = priceSensitive(cents(effectivePrice + p.discount));
    return {
      fba: v.fba,
      referral: v.referral,
      cap: reverse(v.revenue, v.fixed, goal, factor),
    };
  }
  const maxAds = actual ? actual.profit + a.ads * fx : undefined;
  // Split at fee discontinuities before searching. Within each band a cent-rounded
  // commission can move break-even a few cents. Check the neighborhood explicitly.
  const losses: [number, number][] = [];
  function breakEven() {
    if (p.buy === undefined) return;
    const cat = at(r.referral, p.date)?.cats[p.cat];
    const minimum = Math.round(p.discount * 100) + 1;
    const points = [minimum, 100000001];
    if (p.commission === undefined && cat) {
      for (const [v] of cat.bands)
        points.push(Math.round((v + p.discount - p.shipping) * 100) + 1);
      if (cat.tail)
        points.push(
          Math.round((cat.tail[0] + p.discount - p.shipping) * 100) + 1,
        );
    }
    if (p.fba === undefined) {
      const d = at(r.delivery, p.date);
      if (!d) return;
      if (d.scheme === "eu") {
        if (!p.cat && d.lowRestrictedCats.length) return;
        const lim = d.lowRestrictedCats.includes(p.cat)
          ? d.lowRestrictedMax
          : d.lowMax;
        points.push(Math.round((lim + p.discount) * 100) + 1);
      } else {
        if (!p.cat && d.lowExcluded.length) return;
        points.push(
          Math.round((d.prices[0] + p.discount) * 100),
          Math.round((d.prices[1] + p.discount) * 100) + 1,
        );
      }
    }
    const test = (n: number) => {
      const b = priceSensitive(n / 100);
      return b.revenue - b.fixed - p.buy! * (1 + factor) >= -1e-9;
    };
    function firstCovered(lo: number, hi: number) {
      if (test(lo)) return lo;
      const start = lo;
      if (test(hi)) {
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if (test(mid)) hi = mid;
          else lo = mid + 1;
        }
      }
      for (let k = Math.max(start, hi - 100); k <= hi; k++)
        if (test(k)) return k;
    }
    let first: number | undefined;
    points.sort((x, y) => x - y);
    for (let j = 0; j < points.length - 1; j++) {
      const lo = points[j],
        hi = Math.min(100000000, points[j + 1] - 1);
      if (lo > hi || lo < minimum) continue;
      const covered = firstCovered(lo, hi);
      const end = (covered ?? hi + 1) - 1;
      if (first !== undefined && end >= lo) {
        const prev = losses.at(-1);
        if (prev && Math.round(prev[1] * 100) + 1 === lo) prev[1] = end / 100;
        else losses.push([lo / 100, end / 100]);
      }
      first ??= covered;
    }
    return first === undefined ? undefined : first / 100;
  }
  const dutyCost =
    p.buy === undefined && duty ? undefined : (p.buy ?? 0) * duty;
  const returns =
    p.buy === undefined && damage
      ? undefined
      : (s.returns / 100) * s.loss + (p.buy ?? 0) * damage;
  return {
    ...a,
    atItemPrice,
    ship,
    cap,
    actual,
    maxAds,
    stock,
    placement,
    dutyCost,
    returns,
    platform:
      (a.fba + a.referral + a.dsfCost + placement + p.platform) * fx,
    tax: a.vatCost * fx,
    marketing: (p.coupon + p.marketing + a.ads) * fx,
    other: p.pack + p.prep + (route.clearIncluded ? 0 : p.clear) + p.other,
    breakEven: breakEven(),
    losses,
  };
}
export type Quote = ReturnType<typeof quote>;
