import { routeSchema, type Route } from "../storage/model";
export type Pack = { l?: number; w?: number; h?: number; kg?: number };
export function freight(
  c: Route,
  p: Pack,
  opts?: { allowPartial?: boolean },
) {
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
  const actualKg = actual !== undefined ? actual / qty : undefined;
  const dimKg = dim !== undefined ? dim / qty : undefined;
  if (method === "fixed") {
    if (c.fixed === undefined) throw Error("填单件头程");
    return {
      cost: c.fixed + add,
      basis: "单件",
      by: "固定" as const,
      actualKg,
      dimKg,
      divisor: c.divisor,
      partial: undefined as "缺尺寸" | "缺毛重" | undefined,
    };
  }
  if (method === "cube") {
    if (!cc || !c.perCube) throw Error("缺尺寸或每方报价");
    return {
      cost: (cc / 1e6 / qty) * c.perCube + add,
      basis: (cc / 1e6 / qty).toFixed(5) + " m³",
      by: "按方" as const,
      actualKg,
      dimKg,
      divisor: c.divisor,
      partial: undefined as "缺尺寸" | "缺毛重" | undefined,
    };
  }
  let partial: "缺尺寸" | "缺毛重" | undefined;
  let raw: number | undefined;
  if (method === "actual") {
    raw = actual;
  } else if (method === "volume") {
    raw = dim;
  } else if (dim && actual) {
    raw = Math.max(dim, actual);
  } else if (opts?.allowPartial && actual && !dim) {
    raw = actual;
    partial = "缺尺寸";
  } else if (opts?.allowPartial && dim && !actual) {
    raw = dim;
    partial = "缺毛重";
  }
  if (!raw || !c.perKg) throw Error("缺计费规格或公斤报价");
  if (c.min > 0 && qty === 1 && !c.singleShipment)
    throw Error("请填整票件数或确认单件发货");
  const weight = Math.max(c.min, raw);
  const bill = c.step ? Math.ceil(weight / c.step - 1e-10) * c.step : weight;
  const by =
    weight > raw
      ? ("起计重" as const)
      : method === "actual" ||
          partial === "缺尺寸" ||
          (method === "max" && !partial && actual! >= dim!)
        ? ("毛重" as const)
        : ("体积重" as const);
  return {
    cost: (bill * c.perKg) / qty + add,
    basis: (bill / qty).toFixed(3) + " kg",
    by,
    actualKg,
    dimKg,
    divisor: c.divisor,
    partial,
  };
}
