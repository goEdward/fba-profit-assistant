import type { Market } from "../rates";
import { DEFAULT_RATES, type Settings } from "./model";
export type MarketRates = { ocean: number; air: number };
export type LocalRates = Partial<MarketRates> & {
  DE?: Partial<MarketRates>;
  UK?: Partial<MarketRates>;
};
export function applyRates(
  s: Settings,
  local?: LocalRates,
  market: Market = "US",
): Settings {
  const pair = market === "US" ? local : local?.[market];
  if (
    !pair ||
    s.initialized ||
    typeof pair.air !== "number" ||
    typeof pair.ocean !== "number" ||
    ![pair.air, pair.ocean].every((v) => Number.isFinite(v) && v > 0)
  )
    return s;
  const seaName =
    market === "DE" ? "德国卡航" : market === "UK" ? "英国卡航" : "美森海派";
  const airName =
    market === "DE" ? "德国空运" : market === "UK" ? "英国空运" : "空派";
  const builtin = DEFAULT_RATES[market];
  const isBuiltinRate = (c: Settings["routes"][number]) =>
    c.perKg === undefined ||
    (c.id === "sea" && c.perKg === builtin.ocean) ||
    (c.id === "air" && c.perKg === builtin.air);
  const allUnpriced = s.routes.every(
    (c) =>
      isBuiltinRate(c) &&
      c.perCube === undefined &&
      c.method !== "fixed" &&
      !c.carton,
  );
  const baseRoutes =
    market !== "US" && allUnpriced
      ? s.routes.filter((c) => c.id === "sea" || c.id === "air")
      : s.routes;
  return {
    ...s,
    initialized: true,
    allowItemEstimate: s.allowItemEstimate ?? true,
    routes: baseRoutes.map((c) => {
      if (
        !["sea", "air"].includes(c.id) ||
        !isBuiltinRate(c) ||
        c.perCube !== undefined ||
        c.method === "fixed" ||
        c.carton
      )
        return c;
      const air = c.id === "air";
      return {
        ...c,
        name: air ? airName : seaName,
        method: "max",
        divisor: 6000,
        perKg: air ? pair.air : pair.ocean,
      };
    }),
  };
}
