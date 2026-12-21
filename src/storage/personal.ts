import type { Settings } from "./model";
export type LocalRates = { ocean: number; air: number };
export function applyRates(s: Settings, local?: LocalRates): Settings {
  if (
    !local ||
    s.initialized ||
    ![local.air, local.ocean].every((v) => Number.isFinite(v) && v > 0)
  )
    return s;
  return {
    ...s,
    initialized: true,
    allowItemEstimate: s.allowItemEstimate ?? true,
    routes: s.routes.map((c) => {
      if (
        !["sea", "air"].includes(c.id) ||
        c.perKg !== undefined ||
        c.perCube !== undefined ||
        c.method === "fixed" ||
        c.carton
      )
        return c;
      const air = c.id === "air";
      return {
        ...c,
        name: air ? "空派" : "美森海派",
        method: "max",
        divisor: 6000,
        perKg: air ? local.air : local.ocean,
      };
    }),
  };
}
