import { it, expect } from "vitest";
import { feeCategory } from "../src/extraction/category";
import { defaults, base } from "../src/storage/model";
import { applyRates } from "../src/storage/personal";
import { placementEstimate } from "../src/calculations/fees";
import { quote } from "../src/calculations/profit";
import { builtin } from "../src/rates";
const sample = {
  ...base(),
  price: 6.99,
  cat: "美容健康",
  date: "2026-12-20",
  l: 12.8016,
  w: 11.7094,
  h: 5.6896,
  kg: 0.1179340162,
};
it.each([
  ["Beauty & Personal Care›Hair Care›Hair Accessories›Claws", "美容健康"],
  ["Home & Kitchen > Bedding", "家居厨房"],
  ["Home & Kitchen > Furniture > Desks", "家具"],
  ["Clothing, Shoes & Jewelry > Women > Clothing > Dresses", "服装配饰"],
  ["Clothing, Shoes & Jewelry › Women › Shoes", "鞋靴"],
  ["Electronics › Cables", "电子配件"],
  ["Electronics", ""],
  ["Clothing, Shoes & Jewelry", ""],
  ["Pet Supplies › Veterinary Diets", ""],
  ["", ""],
])("识别和拒绝不确定分类 %s", (path, expected) =>
  expect(feeCategory(path)).toBe(expected),
);
it("标准入库估算、重量上限、过期和缺失", () => {
  const calc = (input = {}) =>
    placementEstimate({ ...sample, ...input }, builtin);
  expect(calc()).toBe(0.4);
  expect(calc({ kg: 0.75 * 0.45359237 })).toBe(0.4);
  expect(calc({ kg: 0.75001 * 0.45359237 })).toBe(0.5);
  expect(calc({ kg: 10 })).toBeUndefined();
  expect(calc({ date: "2025-12-01" })).toBeUndefined();
  expect(calc({ l: undefined })).toBeUndefined();
});
it("报价初始化不覆盖已设报价，清空不重新初始化", () => {
  const cfg = defaults();
  cfg.routes[0].perCube = 888;
  const s = applyRates(cfg, { ocean: 20, air: 80 });
  expect(s.routes[0]).toEqual(cfg.routes[0]);
  expect(s.routes[1].perKg).toBe(80);
  delete s.routes[1].perKg;
  expect(applyRates(s, { ocean: 20, air: 80 })).toBe(s);
  expect(applyRates(cfg, { ocean: 20, air: -1 })).toBe(cfg);
});
it("单件头程覆盖和入库免收不重复计费", () => {
  const s = applyRates(defaults(), { ocean: 20, air: 80 });
  const run = (i = {}, idx = 0) =>
    quote({ ...sample, buy: 3, ...i }, s, builtin, s.routes[idx], 7);
  const o = { unitFreight: { sea: 0 } };
  expect(run().placement).toBe(0.4);
  expect(run(o, 1).cap(25)).toBe(run({}, 1).cap(25));
  expect(run(o).cap(30)).toBeGreaterThan(run().cap(30));
  expect(
    run({ ...o, placement: 0 }).actual!.profit - run(o).actual!.profit,
  ).toBeCloseTo(2.8);
  expect(run({ unitFreight: { sea: 8 } }).cap(30)).toBeCloseTo(
    run(o).cap(30) - 8,
  );
});
