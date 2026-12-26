import { it, expect } from "vitest";
import { autoEstimateEnabled, resolvePack } from "../src/calculations/package";
import { defaults, base } from "../src/storage/model";
import { applyRates } from "../src/storage/personal";
import { placementEstimate } from "../src/calculations/fees";
import { quote } from "../src/calculations/profit";
import { builtin } from "../src/rates";

const product = {
  iteml: 12.8016,
  itemw: 11.7094,
  itemh: 5.6896,
  itemKg: 0.1179340162,
};
const pack = {
  l: product.iteml,
  w: product.itemw,
  h: product.itemh,
  kg: product.itemKg,
};
const sample = { ...base(), date: "2026-12-20", price: 9.99, cat: "美容健康" };
it("新配置和旧初始化默认自动估算，新版明确关闭一直生效", () => {
  const legacy = { ...defaults(), initialized: true, allowItemEstimate: false };
  expect(autoEstimateEnabled(defaults())).toBe(true);
  expect(autoEstimateEnabled(legacy)).toBe(true);
  expect(autoEstimateEnabled({ ...legacy, estimatePreferenceSet: true })).toBe(
    false,
  );
});
it("只有商品自身规格时实时估算全套费用，与相同尺寸包装的费用相同", () => {
  // Synthetic test rates only. No local carrier configuration is required.
  const s = applyRates(defaults(), { ocean: 20, air: 80 });
  const r = resolvePack(product, {}, true);
  expect(r.approx).toEqual(["l", "w", "h", "kg"]);
  const p = { ...sample, ...r.pack, approx: r.approx };
  const [sea, air] = s.routes
    .slice(0, 2)
    .map((route) => quote(p, s, builtin, route, 6.6999));
  expect(sea.ship.cost).toBeCloseTo(2.84, 2);
  expect(air.ship.cost).toBeCloseTo(11.37, 2);
  expect(sea.fba).toBe(3.51);
  expect(air.placement).toBe(0.4);
  expect(sea.stock.cost).toBeCloseTo(0.07, 2);
  expect([sea.cap(30), air.cap(25), air.cap(20)]).toEqual([11.97, 6.79, 10.14]);
});
it("商品净重仅补包装毛重，包装尺寸保留", () => {
  const r = resolvePack({ ...product, l: 18, w: 10, h: 2 }, {}, true);
  expect(r.pack).toEqual({ l: 18, w: 10, h: 2, kg: product.itemKg });
  expect(r.approx).toEqual(["kg"]);
});
it("手改一个尺寸不会清空其他估值，包装重量优先于自身重量", () => {
  const r = resolvePack({ ...product, kg: 0.35 }, { w: 11 }, true);
  expect(r.pack).toEqual({ ...pack, w: 11, kg: 0.35 });
  expect(r.approx).toEqual(["l", "h"]);
  expect(placementEstimate({ ...sample, ...r.pack }, builtin)).toBe(0.5);
});
it("后到的包装规格取代估算，手填值不受影响", () => {
  const r = resolvePack(
    { ...product, ...pack, kg: 0.45 },
    { l: 17, kg: 0.2, approx: ["kg"] },
    true,
  );
  expect(r.approx).toEqual([]);
  expect(r.pack).toEqual({ ...pack, l: 17, kg: 0.45 });
});
it("关闭商品估算时继续使用真实包装和手填值", () => {
  const r = resolvePack(
    { ...product, l: 15 },
    { itemEstimate: false, kg: 0.8 },
    true,
  );
  expect(r.pack).toEqual({ l: 15, kg: 0.8 });
  expect(r.available).toEqual(["w", "h"]);
  expect(resolvePack(product, { itemEstimate: true }, false).pack).toEqual(
    pack,
  );
});
it("缺失净重和毛重不造数据，零重不回退", () => {
  const r = resolvePack({ ...product, itemKg: undefined }, {}, true);
  expect(r.missing).toEqual(["kg"]);
  expect(placementEstimate({ ...sample, ...r.pack }, builtin)).toBeUndefined();
  expect(resolvePack(product, { kg: 0 }, true).pack.kg).toBe(0);
});

it("包装尺寸冲突时保留已核实的重量，旧估算不能解锁，手填可恢复", () => {
  const spec = { ...product, kg: 0.45 };
  const conflict = ["l", "w", "h"] as const;
  const partial = resolvePack(spec, { l: 8, approx: ["l"], w: 6 }, true, conflict);
  expect(partial.pack).toEqual({ kg: 0.45, w: 6 });
  expect(partial.missing).toEqual(["l", "h"]);
  expect(partial.approx).toEqual([]);
  expect(resolvePack(spec, { l: 8, w: 6, h: 2 }, true, conflict).missing).toEqual([]);
});
