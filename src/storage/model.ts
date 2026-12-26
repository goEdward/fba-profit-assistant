import { z } from "zod";
import { MARKETS, rateSchema, type Market } from "../rates";
const amount = z.number().min(0).max(1e7),
  positive = amount.positive(),
  percent = amount.max(100),
  margin = percent.lt(100),
  count = positive.int().max(1e6);
export const routeSchema = z.strictObject({
  id: z.string().min(1).max(60),
  name: z.string().trim().min(1).max(40),
  kind: z.enum(["sea", "air"]),
  method: z.enum(["actual", "volume", "max", "cube", "fixed"]),
  perKg: positive.optional(),
  perCube: positive.optional(),
  fixed: amount.optional(),
  divisor: positive,
  min: amount,
  singleShipment: z.boolean().optional(),
  step: amount,
  fee: amount,
  extra: amount,
  dutyIncluded: z.boolean(),
  clearIncluded: z.boolean(),
  target: margin,
  carton: z.boolean(),
  units: count,
  boxes: count,
  tare: amount,
  length: positive.optional(),
  width: positive.optional(),
  height: positive.optional(),
  gross: positive.optional(),
});
export type Route = z.infer<typeof routeSchema>;
export function channel(
  name: string,
  air = false,
  id: string = crypto.randomUUID(),
): Route {
  return {
    id,
    name,
    kind: air ? "air" : "sea",
    method: air ? "max" : "cube",
    divisor: 6000,
    min: 0,
    step: 0,
    fee: 0,
    extra: 0,
    dutyIncluded: false,
    clearIncluded: false,
    target: air ? 25 : 30,
    carton: false,
    units: 1,
    boxes: 1,
    tare: 0,
  };
}
export const settingsSchema = z.strictObject({
  initialized: z.boolean().optional(),
  allowItemEstimate: z.boolean().optional(),
  estimatePreferenceSet: z.boolean().optional(),
  routes: z
    .array(routeSchema)
    .max(24)
    .refine((a) => new Set(a.map((v) => v.id)).size === a.length),
  levels: z.array(margin).max(40),
  airLow: margin,
  fx: positive.optional(),
  spread: percent.lt(100),
  dark: z.boolean(),
  ad: percent,
  returns: percent,
  loss: amount,
  writeoff: percent,
  days: amount.int().max(1500),
  util: amount,
  placement: amount.optional(),
  vat: percent.optional(),
  dsf: percent.max(20).optional(),
  cep: z.boolean().optional(),
  rates: rateSchema.optional(),
});
export type Settings = z.infer<typeof settingsSchema>;
const forMarket = (market: Market) =>
  settingsSchema.refine((s) => !s.rates || s.rates.delivery[0]?.market === market,
    { path: ["rates"], message: "费率与当前站点不符" });
export const marketSettings = {
  US: forMarket("US"), DE: forMarket("DE"), UK: forMarket("UK"),
};
export const DEFAULT_RATES: Record<Market, { ocean: number; air: number }> = {
  US: { ocean: 25, air: 79 },
  DE: { ocean: 24, air: 46 },
  UK: { ocean: 24, air: 34 },
};
export const PREVIOUS_DEFAULT_RATES: Record<
  Market,
  ReadonlyArray<{ ocean: number; air: number }>
> = {
  US: [{ ocean: 19, air: 75 }],
  DE: [{ ocean: 25, air: 50 }],
  UK: [{ ocean: 25, air: 48 }],
};
export function defaults(market: Market = "US"): Settings {
  if (market === "DE")
    return {
      allowItemEstimate: true,
      routes: [
        {
          ...channel("德国卡航", false, "sea"),
          method: "max",
          divisor: 6000,
          perKg: DEFAULT_RATES.DE.ocean,
        },
        {
          ...channel("德国空运", true, "air"),
          perKg: DEFAULT_RATES.DE.air,
        },
      ],
      levels: [0, 10, 15, 20, 25, 30, 35, 40],
      airLow: 20,
      spread: 0,
      dark: false,
      ad: 0,
      returns: 0,
      loss: 0,
      writeoff: 0,
      days: 30,
      util: 0,
      vat: MARKETS.DE.defaultVat,
      dsf: MARKETS.DE.defaultDsf,
      cep: false,
    };
  if (market === "UK")
    return {
      allowItemEstimate: true,
      routes: [
        {
          ...channel("英国卡航", false, "sea"),
          method: "max",
          divisor: 6000,
          perKg: DEFAULT_RATES.UK.ocean,
        },
        {
          ...channel("英国空运", true, "air"),
          perKg: DEFAULT_RATES.UK.air,
        },
      ],
      levels: [0, 10, 15, 20, 25, 30, 35, 40],
      airLow: 20,
      spread: 0,
      dark: false,
      ad: 0,
      returns: 0,
      loss: 0,
      writeoff: 0,
      days: 30,
      util: 0,
      vat: MARKETS.UK.defaultVat,
      dsf: MARKETS.UK.defaultDsf,
    };
  return {
    allowItemEstimate: true,
    routes: [
      {
        ...channel("美森海派", false, "sea"),
        method: "max",
        divisor: 6000,
        perKg: DEFAULT_RATES.US.ocean,
      },
      {
        ...channel("空派", true, "air"),
        perKg: DEFAULT_RATES.US.air,
      },
      channel("快船", false, "boat"),
      channel("快速空运", true, "express"),
    ],
    levels: [0, 10, 15, 20, 25, 30, 35, 40],
    airLow: 20,
    spread: 0,
    dark: false,
    ad: 0,
    returns: 0,
    loss: 0,
    writeoff: 0,
    days: 30,
    util: 0,
  };
}
export const inputSchema = z.strictObject({
  price: positive.multipleOf(0.01),
  l: positive.optional(),
  w: positive.optional(),
  h: positive.optional(),
  kg: positive.optional(),
  buy: amount.optional(),
  unitFreight: z.record(z.string(), amount).optional(),
  date: z.iso.date(),
  cat: z.string(),
  type: z.enum(["auto", "normal", "clothes", "danger"]),
  shipping: amount.multipleOf(0.01),
  discount: amount.multipleOf(0.01),
  adUnit: amount.optional(),
  coupon: amount,
  marketing: amount,
  pack: amount,
  prep: amount,
  clear: amount,
  duty: percent,
  other: amount,
  platform: amount,
  commission: amount.optional(),
  fba: amount.optional(),
  storage: amount.optional(),
  placement: amount.optional(),
  vat: percent.optional(),
  itemEstimate: z.boolean().optional(),
  estTier: z.enum(["envelope", "small", "large"]).optional(),
  approx: z.array(z.string()),
});
export type Input = z.infer<typeof inputSchema>;
export const today = (market: Market = "US") =>
  new Date().toLocaleDateString("sv-SE", { timeZone: MARKETS[market].tz });
export function base(market: Market = "US"): Omit<Input, "price"> {
  return {
    date: today(market),
    cat: "",
    type: "auto",
    shipping: 0,
    discount: 0,
    coupon: 0,
    marketing: 0,
    pack: 0,
    prep: 0,
    clear: 0,
    duty: 0,
    other: 0,
    platform: 0,
    approx: [],
  };
}
export const productKey = (market: string, asin: string) =>
  "item:" + market + ":" + asin;
export const settingsKey = (market: string) => "config:" + market;

export const parcelSchema = routeSchema.pick({
  id: true,
  singleShipment: true,
  units: true,
  boxes: true,
  tare: true,
  length: true,
  width: true,
  height: true,
  gross: true,
  fixed: true,
});
export type Parcel = z.infer<typeof parcelSchema>;
export function splitSettings(s: Settings) {
  const parcels: Parcel[] = [];
  const routes = s.routes.map(
    ({
      units,
      boxes,
      tare,
      length,
      width,
      height,
      gross,
      fixed,
      singleShipment,
      ...rest
    }) => {
      parcels.push({
        id: rest.id,
        singleShipment,
        units,
        boxes,
        tare,
        length,
        width,
        height,
        gross,
        fixed,
      });
      return { ...rest, units: 1, boxes: 1, tare: 0 };
    },
  );
  return { common: { ...s, routes }, parcels };
}
export function mergeSettings(s: Settings, parcels: Parcel[]): Settings {
  return {
    ...s,
    routes: s.routes.map((r) => ({
      ...r,
      ...parcels.find((t) => t.id === r.id),
    })),
  };
}
