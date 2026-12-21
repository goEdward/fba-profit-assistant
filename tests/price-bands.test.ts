import { it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { delivery, commission } from "../src/calculations/fees";
import { quote } from "../src/calculations/profit";
import { base, defaults } from "../src/storage/model";
import { builtin } from "../src/rates";
import { feeCategory } from "../src/extraction/category";
import { extract } from "../src/extraction/amazon";
const pack = {
  ...base(),
  price: 9.99,
  l: 8 * 2.54,
  w: 6 * 2.54,
  h: 2.54,
  kg: (6 / 16) * 0.45359237,
  cat: "服装配饰",
  date: "2026-12-20",
};
it.each([
  ["服装配饰", 9.99, 4, 4.14, 0],
  ["服装配饰", 10, 4.82, 4.99, 1],
  ["服装配饰", 50, 4.82, 4.99, 1],
  ["服装配饰", 50.01, 5.08, 5.26, 2],
  ["家居厨房", 9.99, 3.39, 3.51, 0],
  ["家居厨房", 10, 4.21, 4.36, 1],
] as const)("旺季大标 6oz %s 售价 %s", (cat, price, fee, total, column) => {
  expect(delivery({ ...pack, cat, price }, builtin)).toMatchObject({
    fee,
    total,
    column,
    low: column === 0,
  });
});
it.each([
  ["2026-10-14", 3.68],
  ["2026-10-15", 4],
  ["2027-01-14", 4],
  ["2027-01-15", 3.74],
] as const)("低价服装的旺季边界 %s", (date, fee) => {
  expect(delivery({ ...pack, date }, builtin).fee).toBe(fee);
});
it.each(["汽车动力", "紧凑家电", "乐器影音", "媒体", "电脑"])(
  "低价资格变化 %s",
  (cat) => {
    expect(delivery({ ...pack, cat, date: "2027-01-14" }, builtin).low).toBe(
      true,
    );
    expect(
      delivery({ ...pack, cat, date: "2027-01-15" }, builtin),
    ).toMatchObject({ excluded: true, column: 1, fee: 4.01 });
  },
);
it.each([
  [15, 0.75],
  [15.01, 1.5],
  [20, 2],
  [20.01, 3.4],
])("服装佣金独立分档 %s", (v, fee) =>
  expect(commission(v, pack.cat, builtin, pack.date)).toBe(fee),
);
it("折后商品价决定配送价档，买家运费计入佣金，预览与实际报价一致", () => {
  const s = { ...defaults(), ad: 8 };
  const p = {
    ...pack,
    shipping: 2,
    discount: 1,
    price: 10.99,
    unitFreight: { sea: 2 },
    buy: 4,
  };
  const q = quote(p, s, builtin, s.routes[0], 7);
  expect(q.fba).toBe(4.14);
  expect(q.referral).toBe(0.6);
  expect(q.atItemPrice(9.99, 30).cap).toBe(q.cap(30));
  const other = quote({ ...p, price: 11 }, s, builtin, s.routes[0], 7);
  expect(q.atItemPrice(10, 30)).toEqual({
    cap: other.cap(30),
    fba: 4.99,
    referral: 0.6,
  });
  expect(other.cap(30)).toBeLessThan(q.cap(30));
  expect(
    quote(
      { ...p, fba: 0, commission: 0 },
      s,
      builtin,
      s.routes[0],
      7,
    ).atItemPrice(10, 30),
  ).toMatchObject({ fba: 0, referral: 0 });
  expect(() => q.atItemPrice(9.999, 30)).toThrow();
});
it("配送表可独立指定，临界计费重不截断", () => {
  expect(delivery({ ...pack, type: "normal" }, builtin).total).toBe(3.51);
  expect(delivery({ ...pack, type: "danger" }, builtin).kind).toBe("danger");
  expect(
    delivery(
      {
        ...pack,
        cat: "鞋靴",
        price: 109.95,
        l: 14 * 2.54,
        w: 8.25 * 2.54,
        h: 5.12 * 2.54,
        kg: 1.5 * 0.45359237,
      },
      builtin,
    ),
  ).toMatchObject({ nearLb: 4.25, total: 8.54 });
});
it.each([
  ["Clothing, Shoes & Jewelry", ""],
  ["Clothing, Shoes & Jewelry › Women › Tops, Tees & Blouses", "服装配饰"],
  ["Sports & Outdoors › Men’s Clothing › Pants", "服装配饰"],
  ["Baby Products › Baby Girls › Bodysuits", "服装配饰"],
  ["Pet Supplies › Dog Clothing", "宠物普通"],
  ["Toys & Games › Doll Clothing", "玩具游戏"],
  ["Clothing, Shoes & Jewelry › Women › Shoes", "鞋靴"],
  ["Clothing, Shoes & Jewelry › Men › Watches", "钟表"],
  ["Clothing, Shoes & Jewelry › Women › Handbags", "箱包"],
  ["Clothing, Shoes & Jewelry › Women › Jewelry", "珠宝"],
  ["Clothing › Women › Coats", "服装配饰"],
])("分类 %s", (path, cat) => expect(feeCategory(path)).toBe(cat));
it.each([
  '<div id="wayfinding-breadcrumbs_container"><a>Clothing, Shoes &amp; Jewelry</a><a>Women</a><a>Leggings</a></div>',
  '<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"name":"Sports & Outdoors"},{"name":"Men’s Clothing"}]}</script>',
])("从链接或结构化导航识别服装 %#", (html) => {
  const dom = new JSDOM(html, { url: "https://www.amazon.com/dp/B0C7GFK353" });
  const path = extract(dom.window.document)!.category;
  dom.window.close();
  expect(feeCategory(path)).toBe("服装配饰");
});

// SellerSprite public calculator, same package and peak settings, Clothing yes/no.
// The two prices are controlled scenarios for a real package, not observed offers.
it.each([
  ["clothes", 9.99, 6.54, 0.23, 6.77],
  ["clothes", 10, 7.36, 0.26, 7.62],
  ["normal", 9.99, 6.26, 0.22, 6.48],
  ["normal", 10, 7.08, 0.25, 7.33],
] as const)(
  "B0C7GFK353 相同包装 %s $%s 配送明细",
  (type, price, fee, fuel, total) => {
    const item = {
      ...pack,
      type,
      price,
      l: 11.34 * 2.54,
      w: 10.12 * 2.54,
      h: 3.54 * 2.54,
      kg: 1.48 * 0.45359237,
    };
    expect(delivery(item, builtin)).toMatchObject({ fee, fuel, total });
  },
);
it("未知收费类目不悄悄套普通表，指定费表仍要核低价资格", () => {
  const item = { ...pack, cat: "" };
  expect(() => delivery(item, builtin)).toThrow("指定配送费表");
  expect(delivery({ ...item, type: "clothes" }, builtin).total).toBe(4.14);
  expect(() =>
    delivery({ ...item, type: "clothes", date: "2027-01-15" }, builtin),
  ).toThrow("低价资格");
});
it("袜子、连裤袜与鞋分开", () => {
  expect(
    feeCategory("Clothing, Shoes & Jewelry › Women › Socks & Hosiery › Tights"),
  ).toBe("服装配饰");
  expect(feeCategory("Clothing, Shoes & Jewelry › Men › Shoes › Boots")).toBe(
    "鞋靴",
  );
});

// 2026-12-21 CST live package. SellerSprite Clothing + peak manually recalculated.
it.each([
  [9.99, 3.06, 0.11, 3.17],
  [10, 3.94, 0.14, 4.08],
])("B0FKN8P33Q 小标服装切换 $%s", (price, fee, fuel, total) => {
  const p = {
    ...pack,
    price,
    l: 30.48,
    w: 25.4,
    h: 1.27,
    kg: 0.226796185,
    cat: feeCategory(
      "Clothing, Shoes & Jewelry › Women › Clothing › Active › Athletic Socks",
    ),
  };
  expect(delivery(p, builtin)).toMatchObject({
    name: "小标",
    fee,
    fuel,
    total,
    kind: "clothes",
  });
  expect(commission(price, p.cat, builtin, p.date)).toBe(0.5);
});
it.each([
  "Watches › Watch Bands",
  "Jewelry › Jewelry Boxes",
  "Jewelry › Jewelry Organizers",
])("完整路径排除 %s", (path) => expect(feeCategory(path)).toBe(""));
