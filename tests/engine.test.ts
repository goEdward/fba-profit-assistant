import { it, expect } from "vitest";
import {
  channel,
  defaults,
  base,
  type Input,
  inputSchema,
  settingsSchema,
} from "../src/storage/model";
import { builtin as rates, at, rateSchema } from "../src/rates";
import { delivery, size, storage, commission } from "../src/calculations/fees";
import { freight } from "../src/calculations/freight";
import { quote, reverse, forward, exchange } from "../src/calculations/profit";
const s = defaults(),
  date = "2026-12-20",
  sea = channel("sea"),
  air = channel("air", true);
const inches = (l: number, w: number, h: number, lb: number) => ({
  l: l * 2.54,
  w: w * 2.54,
  h: h * 2.54,
  kg: lb * 0.45359237,
});
const p: Input = {
  ...base(),
  ...inches(10, 6, 0.5, 0.125),
  price: 20,
  date,
  cat: "家居厨房",
  placement: 0,
};
it("验收固定案例，完整引擎", () => {
  const item = { ...p, price: 20, commission: 3, fba: 5, storage: 0, buy: 10 };
  const calc = (fixed: number) =>
    quote(item, s, rates, { ...sea, method: "fixed", fixed }, 5);
  const a = calc(8),
    b = calc(30);
  expect([a.cap(30), b.cap(25), b.cap(20)]).toEqual([22, 5, 10]);
  expect([
    a.actual?.profit,
    a.actual?.margin,
    b.actual?.profit,
    b.actual?.margin,
  ]).toEqual([42, 42, 20, 20]);
  expect(a.breakEven).toBe(11.6);
  expect(a.actual?.roi).toBeCloseTo((42 / 58) * 100);
});
it("汇率与非法值", () => {
  expect(exchange(20, 7.1)).toBe(142);
  expect(() => exchange(1, 0)).toThrow();
  for (const price of [undefined, 0, -1, NaN, Infinity, 0.001])
    expect(inputSchema.safeParse({ ...p, price }).success).toBe(false);
  expect(() => forward(0, 0, 1)).toThrow();
  expect(settingsSchema.safeParse({ ...s, returns: 101 }).success).toBe(false);
});
it("负上限保留，向下取整", () => {
  expect(reverse(100, 82, 30)).toBe(-12);
  expect(reverse(100, 10.001, 10)).toBe(79.99);
  expect(reverse(100, 90.001, 10)).toBe(-0.01);
});
it("采购价联动费用代入，分位最大值", () => {
  for (const target of [0, 10, 20, 33.5, 40])
    for (const f of [0, 0.01, 0.21, 1.5]) {
      const x = reverse(113.11, 13.937, target, f);
      expect(forward(113.11, 13.937, x, f).margin).toBeGreaterThanOrEqual(
        target - 1e-10,
      );
      expect(forward(113.11, 13.937, x + 0.01, f).margin).toBeLessThan(target);
    }
});
it("整票分摊和进位，准确模式不重复加箱皮", () => {
  const c = {
    ...air,
    carton: true,
    length: 30,
    width: 40,
    height: 50,
    gross: 9.1,
    boxes: 2,
    units: 20,
    min: 20.2,
    step: 0.5,
    tare: 5,
    perKg: 10,
    extra: 1,
  };
  expect(freight(c, {}).cost).toBe((20.5 * 10) / 40 + 1);
  expect(freight({ ...c, method: "cube", perCube: 1000 }, {}).cost).toBe(4);
  expect(freight({ ...c, min: 0, method: "actual" }, {}).cost).toBe(
    (18.5 * 10) / 40 + 1,
  );
});
it("快速实重 / 泡重 / 按方 / 快递起计", () => {
  const dims = { l: 30, w: 20, h: 10, kg: 0.5 };
  expect(freight({ ...sea, perCube: 1000 }, dims).cost).toBe(6);
  expect(freight({ ...air, perKg: 20, divisor: 5000 }, dims).cost).toBe(24);
  expect(freight({ ...air, perKg: 20, method: "volume" }, dims).cost).toBe(20);
  expect(
    freight({ ...air, perKg: 20, method: "actual", units: 20, tare: 1 }, dims)
      .cost,
  ).toBe(11);
  expect(freight({ ...air, perKg: 20, units: 10, min: 21 }, dims).cost).toBe(
    42,
  );
  expect(() => freight({ ...air, perKg: 20 }, { kg: 1 })).toThrow();
  expect(() => freight(sea, dims)).toThrow();
});
it("标准、超规、体积重边界", () => {
  const f = (...args: Parameters<typeof inches>) =>
    size(inches(...args), rates.delivery[1]);
  expect(f(15, 12, 0.75, 1).row).toBe(7);
  expect(f(15, 12, 0.751, 1).name).toBe("大标");
  expect(f(18, 14, 8, 20).name).toBe("大标");
  expect(f(18.01, 14, 8, 20).name).toBe("小号大件");
  expect(f(10, 6, 0.5, 0.125).row).toBe(0);
  expect(f(10, 6, 0.5, 0.126).row).toBe(1);
  expect(() => f(70, 8, 8, 5)).toThrow();
  expect(() => delivery({ ...p, kg: undefined }, rates)).toThrow();
});
it.each([
  [13.8, 9, 0.7, 2.88 / 16, 9, 2.49, 2.68, 2.72],
  [12.6, 6.6, 5.5, 3.35, 20, 7.13, 7.67, 7.32],
  [24, 7.5, 6, 7.9, 60, 10.21, 11.25, 10.24],
])("官方示例 %s inch 跨期", (l, w, h, lb, price, ...expected) => {
  const a = { ...p, ...inches(l, w, h, lb), price };
  expect(
    rates.delivery.map((d) => delivery({ ...a, date: d.from }, rates).fee),
  ).toEqual(expected);
});
it("价档、旺季、低价类目排除及燃油", () => {
  const f = (d: string, price = 9.99, cat = "汽车动力") =>
    delivery({ ...p, date: d, price, cat }, rates);
  expect(f("2026-04-16").fuel).toBe(0);
  expect(f("2026-04-17").fuel).toBe(0.09);
  expect(f("2026-10-14").fee).toBe(2.43);
  expect(f("2026-10-15").fee).toBe(2.62);
  expect(f("2027-01-14").fee).toBe(2.62);
  expect(f("2027-01-15").fee).toBe(3.75);
  expect(f("2027-01-15", 9, "家居厨房").fee).toBe(2.64);
  expect(f(date, 10).fee).toBe(3.51);
  expect(f(date, 50).fee).toBe(3.51);
  expect(f(date, 50.01).fee).toBe(3.77);
  expect(() => f("2027-10-15")).toThrow();
});
it("最低、全额阶梯和分段佣金", () => {
  expect(commission(1, "家居厨房", rates, date)).toBe(0.3);
  expect(commission(14, "服装配饰", rates, date)).toBe(0.7);
  expect(commission(21, "服装配饰", rates, date)).toBe(3.57);
  expect(commission(150, "电子配件", rates, date)).toBe(19);
  expect(() => commission(99, "", rates, date)).toThrow();
});
it("仓储跨月、按日、统一后不叠加旧费用", () => {
  const a = { ...p, ...inches(18, 12, 8, 10) };
  expect(storage({ ...a, date: "2026-11-01" }, rates, 31, 0).cost).toBeCloseTo(
    2.4,
  );
  expect(storage({ ...a, date: "2027-03-01" }, rates, 59, 3).cost).toBeCloseTo(
    0.78 * 2 + 3 / 31,
  );
  expect(storage({ ...a, date: "2027-03-01" }, rates, 28, 30).cost).toBeCloseTo(
    0.78,
  );
  expect(
    storage({ ...a, date: "2027-09-01" }, rates, 212, 20).cost,
  ).toBeCloseTo(7 * 0.78 + 2 + 2 / 31);
  expect(
    storage({ ...a, date: "2027-03-01", type: "danger" }, rates, 28, 0).cost,
  ).toBeCloseTo(0.99);
});
it("覆盖优先，含税含尾程不重复", () => {
  const a = {
    ...p,
    buy: 20,
    duty: 10,
    clear: 2,
    storage: 1,
    fba: 3,
    commission: 2,
    adUnit: 1,
  };
  const b = { ...s, ad: 20, returns: 10, writeoff: 50, loss: 2 };
  const c = {
    ...sea,
    method: "fixed" as const,
    fixed: 1,
    dutyIncluded: true,
    clearIncluded: true,
  };
  const q = quote(a, b, rates, c, 7);
  expect(q.fixed).toBeCloseTo(50.2);
  expect(q.actual?.total).toBeCloseTo(71.2);
  expect(q.maxAds).toBeCloseTo(75.8);
  const q2 = quote(
    a,
    b,
    rates,
    { ...c, dutyIncluded: false, clearIncluded: false },
    7,
  );
  expect(q2.actual?.total).toBeCloseTo(75.2);
  const buy = q2.cap(30);
  expect(
    quote(
      { ...a, buy },
      b,
      rates,
      { ...c, dutyIncluded: false, clearIncluded: false },
      7,
    ).actual!.margin,
  ).toBeGreaterThanOrEqual(30);
  expect(quote({ ...a, placement: undefined }, s, rates, c, 7).placement).toBe(
    0.32,
  );
});
it("导入结构与日期重叠", () => {
  expect(at(rates.delivery, "2027-01-14")?.peak).toBe(true);
  expect(
    rateSchema.safeParse({
      ...rates,
      delivery: [...rates.delivery, ...rates.delivery],
    }).success,
  ).toBe(false);
  expect(
    rateSchema.safeParse({
      ...rates,
      fuel: [{ ...rates.fuel[0], percent: -1 }],
    }).success,
  ).toBe(false);
});

it.each([
  ["B08XVVJ992", 6.99, 12.8016, 11.7094, 5.6896, 0.1179340162, 0.56, 3.51],
  ["B0FLK6CLYF", 14.99, 19.1008, 11.303, 5.4102, 0.15904082473125, 2.25, 4.64],
  ["B0GTZ23XSG", 18.99, 19.2024, 11.303, 5.207, 0.16811267213125, 2.85, 4.36],
] as const)(
  "实读规格复算 %s（预期取自公开表）",
  (_, price, l, w, h, kg, ref, expected) => {
    const item = { ...p, l, w, h, kg, price, cat: "美容健康" };
    expect(delivery(item, rates).total).toBe(expected);
    expect(commission(price, item.cat, rates, date)).toBe(ref);
  },
);
it.each([
  ["美容健康", 4.97, 0.4],
  ["家具", 70.91, 10.64],
  ["电子配件", 7.48, 1.12],
  ["电脑", 110, 8.8],
] as const)("官方计算器佣金对照 %s", (cat, price, value) => {
  expect(commission(price, cat, rates, date)).toBe(value);
});
it("配送服装、危险品单独取表", () => {
  expect(
    delivery({ ...p, ...inches(13, 9, 0.85, 5.4 / 16), type: "clothes" }, rates)
      .fee,
  ).toBe(5.05);
  expect(delivery({ ...p, type: "danger" }, rates).fee).not.toBe(
    delivery(p, rates).fee,
  );
});
it("不支持的费用版本和缺失参数必须阻断", () => {
  const c = { ...air, perKg: 35 };
  expect(() => quote({ ...p, date: "2027-10-16" }, s, rates, c, 7)).toThrow();
  expect(() => quote({ ...p, cat: "" }, s, rates, c, 7)).toThrow();
  expect(() => quote({ ...p, l: undefined }, s, rates, c, 7)).toThrow();
});
it("整票起计不自动套到一个商品", () => {
  const route = { ...air, perKg: 20, min: 20 };
  expect(() => freight(route, p)).toThrow("整票");
  expect(freight({ ...route, singleShipment: true }, p).cost).toBe(400);
});
it("附加费表断档须提示", () => {
  expect(() => delivery(p, { ...rates, fuel: [rates.fuel[0]] })).toThrow(
    "版本缺失",
  );
});
it("折扣、买家付运费与广告基数各计一次", () => {
  const q = quote(
    { ...p, discount: 1, shipping: 2, coupon: 0.5, storage: 0, fba: 1 },
    { ...s, ad: 10 },
    rates,
    { ...sea, method: "fixed", fixed: 0 },
    7,
  );
  expect(q.revenue).toBe(147);
  expect(q.marketing).toBeCloseTo(18.2);
  expect(q.referral).toBe(3.15);
});
it("整箱只要求参与计费的参数", () => {
  const route = { ...air, carton: true, perKg: 10, perCube: 1000 };
  expect(freight({ ...route, method: "actual", gross: 2 }, {}).cost).toBe(20);
  const dims = { ...route, length: 20, width: 30, height: 10 };
  expect(freight({ ...dims, method: "cube" }, {}).cost).toBe(6);
  expect(freight({ ...dims, method: "volume" }, {}).cost).toBe(10);
  expect(() => freight(dims, {})).toThrow();
});
it("仓储分档独立于配送，禁止越过尺寸有效期", () => {
  const late = { ...p, date: "2027-12-01" };
  expect(storage(late, rates, 10, 0).cost).toBeGreaterThan(0);
  expect(() => delivery(late, rates)).toThrow();
  expect(() =>
    storage(
      late,
      { ...rates, storageSize: rates.storageSize!.slice(0, 1) },
      10,
      0,
    ),
  ).toThrow(/尺寸/);
});
it("低价档首次保本后仍展示跨档亏损区间", () => {
  const item = {
    ...p,
    cat: "家居厨房",
    price: 9.99,
    storage: 0,
    commission: 0,
    buy: 0,
  };
  const route = { ...sea, method: "fixed" as const, fixed: 0 };
  item.buy = 10.72 - delivery(item, rates, 10).total;
  const q = quote(item, s, rates, route, 1);
  expect(q.breakEven!).toBeLessThan(10);
  expect(q.losses).toContainEqual([10, 10.71]);
});
