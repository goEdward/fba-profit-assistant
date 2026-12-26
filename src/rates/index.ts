import { z } from "zod";
import usData from "./US/2026-27.json";
import deData from "./DE/2026-27.json";
import ukData from "./UK/2026-27.json";

export type Market = "US" | "DE" | "UK";
export type Currency = "USD" | "EUR" | "GBP";
export const MARKETS: Record<
  Market,
  {
    code: Market;
    label: string;
    short: string;
    currency: Currency;
    symbol: "$" | "€" | "£";
    tz: string;
    dateLabel: string;
    hasPlacement: boolean;
    defaultVat: number;
    defaultDsf: number;
    hasCep: boolean;
  }
> = {
  US: {
    code: "US",
    label: "美国站",
    short: "美国 US",
    currency: "USD",
    symbol: "$",
    tz: "America/Los_Angeles",
    dateLabel: "美西销售日",
    hasPlacement: true,
    defaultVat: 0,
    defaultDsf: 0,
    hasCep: false,
  },
  DE: {
    code: "DE",
    label: "德国站",
    short: "德国 DE",
    currency: "EUR",
    symbol: "€",
    tz: "Europe/Berlin",
    dateLabel: "德国销售日",
    hasPlacement: false,
    defaultVat: 19,
    defaultDsf: 0,
    hasCep: true,
  },
  UK: {
    code: "UK",
    label: "英国站",
    short: "英国 UK",
    currency: "GBP",
    symbol: "£",
    tz: "Europe/London",
    dateLabel: "英国销售日",
    hasPlacement: false,
    defaultVat: 20,
    defaultDsf: 2,
    hasCep: false,
  },
};
export const SUPPORTED_MARKETS: readonly Market[] = ["US", "DE", "UK"];
export const isSupportedMarket = (m?: string): m is Market =>
  m === "US" || m === "DE" || m === "UK";

const n = z.number().min(0).max(1e6),
  pos = n.positive(),
  pct = n.max(100);
const pair = z.tuple([n, n]),
  triple = z.tuple([pos, pos, pos]),
  quad = z.tuple([pos, pos, pos, pos]);
const table = z.object({
  standard: z.array(triple).length(21),
  stepOz: pos,
  increment: n,
  bulky: z.array(z.array(pair).length(3)).length(4),
});
const common = z.object({
  market: z.enum(["US", "DE", "UK"]),
  currency: z.enum(["USD", "EUR", "GBP"]),
  from: z.iso.date(),
  to: z.iso.date(),
  checked: z.iso.date(),
  source: z.url({ protocol: /^https$/ }),
  scope: z.string().min(1),
});
const band = z
  .array(pair)
  .refine((a) =>
    a.every(([v, p], i) => p <= 100 && v > 0 && (!i || v > a[i - 1][0])),
  );
const usDelivery = common.extend({
  type: z.literal("delivery"),
  scheme: z.literal("us").optional(),
  peak: z.boolean(),
  sizeSource: z.url(),
  lowSource: z.url(),
  lowExcluded: z.array(z.string()),
  prices: pair.refine(([a, b]) => b > a && a > 0),
  divisor: pos,
  small: quad.refine((a) => a[3] === 1),
  large: quad,
  bulky: z.array(triple).length(4),
  maxGirth: pos,
  maxLb: pos,
  minSide: pos,
  normal: table,
  clothes: table,
  danger: table,
});
const euEnvelope = z.object({
  name: z.string().min(1),
  maxCm: triple,
  maxG: pos,
  lowFee: pos,
  fee: pos,
});
const euLowParcel = z.object({
  name: z.string().min(1),
  maxCm: triple,
  maxG: pos,
  fee: pos,
});
const euParcel = z.object({
  name: z.string().min(1),
  maxCm: triple,
  maxUnitG: pos,
  maxDimG: pos,
  tiers: z
    .array(z.tuple([pos, pos]))
    .min(1)
    .refine((a) => a.every(([g], i) => !i || g > a[i - 1][0])),
}).refine((p) => (p.tiers.at(-1)?.[0] ?? 0) >= Math.max(p.maxUnitG, p.maxDimG),
  "包裹费表未覆盖最大计费重量");
const euSelectedParcel = z.object({
  name: z.string().min(1),
  maxCm: triple,
  maxUnitG: pos,
  baseFee: pos,
  stepFee: n,
});
const euOversize = z.object({
  name: z.string().min(1),
  maxCm: triple.optional(),
  maxLongest: pos.optional(),
  maxGirth: pos.optional(),
  minUnitG: n.optional(),
  maxUnitG: pos,
  maxDimG: pos.optional(),
  baseG: pos,
  baseFee: pos,
  perKg: n,
  special: z.boolean().optional(),
  specialTiers: z.array(z.tuple([pos, pos])).optional(),
});
const euDelivery = common.extend({
  type: z.literal("delivery"),
  scheme: z.literal("eu"),
  peak: z.boolean(),
  sizeSource: z.url(),
  lowSource: z.url(),
  lowMax: pos,
  lowRestrictedMax: pos,
  lowRestrictedCats: z.array(z.string()),
  selectedCats: z.array(z.string()),
  divisor: pos,
  dangerAdd: n,
  cepDiscount: n,
  envelopes: z.array(euEnvelope).min(1),
  lowParcels: z.array(euLowParcel).min(1),
  parcels: z.array(euParcel).min(1),
  selectedParcels: z.array(euSelectedParcel).min(1),
  apparelParcels: z.array(euSelectedParcel).min(1).optional(),
  oversize: z.array(euOversize).min(1),
});
export type UsDeliveryRule = z.infer<typeof usDelivery>;
export type EuDeliveryRule = z.infer<typeof euDelivery>;
const delivery = z.union([usDelivery, euDelivery]);
const dates = (a: { from: string; to: string }[]) =>
  a.every((x, i) => x.from <= x.to && (!i || x.from > a[i - 1].to));
const placementRows = z
  .array(triple)
  .min(1)
  .refine((a) =>
    a.every(([lb, lo, hi], i) => lo <= hi && (!i || lb > a[i - 1][0])),
  );
export const rateSchema = z.strictObject({
  placement: z
    .array(
      common.extend({
        type: z.literal("placement"),
        small: placementRows,
        large: placementRows,
      }),
    )
    .refine(dates)
    .default([]),
  storageSize: z
    .array(
      usDelivery
        .pick({
          market: true,
          currency: true,
          from: true,
          to: true,
          checked: true,
          source: true,
          scope: true,
          divisor: true,
          small: true,
          large: true,
          bulky: true,
          maxGirth: true,
          maxLb: true,
          minSide: true,
        })
        .extend({ type: z.literal("size") }),
    )
    .min(1)
    .refine(dates)
    .optional(),
  delivery: z.array(delivery).min(1).refine(dates),
  fuel: z
    .array(common.extend({ type: z.literal("fuel"), percent: pct }))
    .min(1)
    .refine(dates),
  storage: z
    .array(
      common.extend({
        type: z.literal("storage"),
        unified: z.boolean(),
        volumeUnit: z.enum(["ft3", "m3"]).optional(),
        base: pair,
        peak: pair,
        fashionBase: n.optional(),
        fashionPeak: n.optional(),
        danger: z.tuple([n, n, n, n]),
        dangerRate: z.tuple([n, n, n, n]).optional(),
        fashion: z.array(z.string()),
        age: z
          .array(z.tuple([pos, n, n, n]))
          .min(1)
          .refine((a) => a.every((v, i) => !i || v[0] > a[i - 1][0])),
      }),
    )
    .min(1)
    .refine(dates),
  referral: z
    .array(
      common.extend({
        type: z.literal("referral"),
        cats: z.record(
          z.string(),
          z.object({
            min: n,
            mode: z.enum(["whole", "parts"]),
            bands: band,
            percent: pct,
            tail: z.tuple([pos, pct]).optional(),
          }),
        ),
      }),
    )
    .min(1)
    .refine(dates),
}).refine((rates) => {
  const market = rates.delivery[0]?.market;
  if (!market) return false;
  const currency = MARKETS[market].currency;
  return Object.values(rates).every((versions) =>
    versions?.every((v) => v.market === market && v.currency === currency)
  ) && rates.delivery.every((v) => (v.scheme === "eu") === (market !== "US"));
}, "费表站点、币种或配送规则不一致");
export type Rates = z.infer<typeof rateSchema>;
export const builtin = rateSchema.parse(usData);
export const builtins: Record<Market, Rates> = {
  US: builtin,
  DE: rateSchema.parse(deData),
  UK: rateSchema.parse(ukData),
};
export const builtinFor = (market: Market = "US") => builtins[market];
export const ratesMarket = (r: Rates): Market => r.delivery[0]?.market ?? "US";
export function at<T extends { from: string; to: string }>(
  list: T[],
  date: string,
) {
  return list.find((x) => date >= x.from && date <= x.to);
}
