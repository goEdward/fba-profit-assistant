import { z } from "zod";
import data from "./US/2026-27.json";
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
  market: z.literal("US"),
  currency: z.literal("USD"),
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
const delivery = common.extend({
  type: z.literal("delivery"),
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
      delivery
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
        base: pair,
        peak: pair,
        danger: z.tuple([n, n, n, n]),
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
          }),
        ),
      }),
    )
    .min(1)
    .refine(dates),
});
export type Rates = z.infer<typeof rateSchema>;
export const builtin = rateSchema.parse(data);
export function at<T extends { from: string; to: string }>(
  list: T[],
  date: string,
) {
  return list.find((x) => date >= x.from && date <= x.to);
}
