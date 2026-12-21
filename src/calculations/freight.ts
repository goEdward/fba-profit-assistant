import { routeSchema, type Route } from "../storage/model";
export type Pack = { l?: number; w?: number; h?: number; kg?: number };
export function freight(c: Route, p: Pack) {
  if (!routeSchema.safeParse(c).success) throw Error("渠道参数无效");
  const { carton, units, boxes, method } = c;
  const qty = units * boxes;
  const [l, w, h, kg] = carton
    ? [c.length, c.width, c.height, c.gross]
    : [p.l, p.w, p.h, p.kg];
  const volume = l && w && h && Math.min(l, w, h) > 0 ? l * w * h : undefined;
  const actual =
    kg && kg > 0 ? (carton ? kg : kg * units + c.tare) * boxes : undefined;
  const cc = volume ? volume * (carton ? boxes : qty) : undefined;
  const dim = cc ? cc / c.divisor : undefined;
  const add = c.fee + c.extra;
  if (method === "fixed") {
    if (c.fixed === undefined) throw Error("填单件头程");
    return { cost: c.fixed + add, basis: "单件" };
  }
  if (carton && (!actual || !cc)) throw Error("填外箱尺寸和毛重");
  if (method === "cube") {
    if (!cc || !c.perCube) throw Error("缺尺寸或每方报价");
    return {
      cost: (cc / 1e6 / qty) * c.perCube + add,
      basis: (cc / 1e6 / qty).toFixed(5) + " m³",
    };
  }
  const raw =
    method === "actual"
      ? actual
      : method === "volume"
        ? dim
        : dim && actual
          ? Math.max(dim, actual)
          : undefined;
  if (!raw || !c.perKg) throw Error("缺计费规格或公斤报价");
  if (c.min > 0 && qty === 1 && !c.singleShipment)
    throw Error("请填整票件数或确认单件发货");
  const weight = Math.max(c.min, raw);
  const bill = c.step ? Math.ceil(weight / c.step - 1e-10) * c.step : weight;
  return {
    cost: (bill * c.perKg) / qty + add,
    basis: (bill / qty).toFixed(3) + " kg",
  };
}
