import { expect, it } from "vitest";
import { delivery, seasonalFees, weightBand } from "../src/calculations/fees";
import { builtin } from "../src/rates";
import { base } from "../src/storage/model";

const p = {
  ...base(),
  cat: "美容健康",
  price: 9.99,
  date: "2026-12-20",
  l: 5.04 * 2.54,
  w: 4.61 * 2.54,
  h: 2.24 * 2.54,
  kg: 0.26 * 0.45359237,
};
it("发夹按体积重进入大标 >4 至 8 oz，非按磅线性计费", () => {
  const d = delivery(p, builtin);
  expect(d.lb).toBeCloseTo(0.3744, 4);
  expect(d.total).toBe(3.51);
  expect(weightBand(d).label).toBe(">4 至 8 oz");
});
it.each([
  [0.125, 0.5, "美容健康", 0, 2],
  [0.12501, 0.5, "美容健康", 2, 4],
  [0.25, 1, "美容健康", 0, 4],
  [0.25001, 1, "美容健康", 4, 8],
  [0.5, 1, "美容健康", 4, 8],
  [0.50001, 1, "美容健康", 8, 12],
  [3, 1, "美容健康", 44, 48],
  [3.01, 1, "美容健康", 48, 52],
  [3.01, 1, "服装配饰", 48, 56],
  [21.2, 1, "美容健康", 336, 352],
] as const)(
  "磅 %s 高 %s 英寸 %s 区间 %s~%s oz",
  (lb, h, cat, lowerOz, upperOz) => {
    const d = delivery(
      { ...p, cat, l: 5, w: 3, h: h * 2.54, kg: lb * 0.45359237 },
      builtin,
    );
    expect(weightBand(d)).toMatchObject({ lowerOz, upperOz });
  },
);
it.each([
  "2026-04-16",
  "2026-04-17",
  "2026-10-14",
  "2026-10-15",
  "2027-01-14",
  "2027-01-15",
])("按日匹配且展示不改写覆盖值 %s", (date) => {
  const manual = { ...p, date, fba: 0 };
  const rows = seasonalFees(manual, builtin, date);
  expect(rows).toHaveLength(4);
  expect(rows.filter((a) => a.selected)).toHaveLength(1);
  expect(rows.find((a) => a.selected)?.fee).toEqual(
    delivery({ ...p, date }, builtin),
  );
  expect(rows[0].fee?.fuel).toBe(0);
  expect(rows[1].fee?.fuel).toBeGreaterThan(0);
  expect(rows[2].fee?.total).toBe(3.51);
  expect(manual.fba).toBe(0);
});
it("缺日期或缺包装不可套用其他月份的金额", () => {
  expect(seasonalFees(p, builtin, "2028-01-01").some((r) => r.selected)).toBe(
    false,
  );
  expect(
    seasonalFees({ ...p, kg: undefined }, builtin, p.date).every((r) => !r.fee),
  ).toBe(true);
});
