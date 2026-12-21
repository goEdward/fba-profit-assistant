import { expect, it } from "vitest";
import { JSDOM } from "jsdom";
import { extract } from "../src/extraction/amazon";
import { resolveCategory } from "../src/extraction/category";
import { guardVariant } from "../src/sidepanel/useProduct";
const fashion = "Clothing, Shoes & Jewelry";
function sample(html: string) {
  const dom = new JSDOM(html, { url: "https://www.amazon.com/dp/B0FKN8P33Q" });
  const p = extract(dom.window.document)!;
  dom.window.close();
  return p;
}
it.each([
  [
    "Women › Clothing › Active › Athletic Socks",
    "Women's Yoga Socks",
    "服装配饰",
  ],
  [
    "Women › Shoes › Athletic › Running › Road Running",
    "Women's Road Running Shoes",
    "鞋靴",
  ],
  ["Women › Jewelry › Earrings › Hoop", "Women's Hoop Earrings", "珠宝"],
  [
    "Women › Handbags & Wallets › Crossbody Bags",
    "Women's Crossbody Handbags",
    "箱包",
  ],
  ["Men › Watches › Wrist Watches", "Men's Wrist Watches", "钟表"],
])("前台导航与 BSR 交叉验证 %s", (crumbs, leaf, expected) => {
  const p = sample(
    `<div id="wayfinding-breadcrumbs_feature_div">${fashion} › ${crumbs}</div><div id="detailBullets_feature_div"><ul><li><b>Best Sellers Rank:</b> #1,099 in ${fashion} (<a>See Top 100 in ${fashion}</a>) <ul><li>#5 in <a>${leaf}</a></li></ul></li></ul></div>`,
  );
  expect(p.bsr).toEqual([fashion, leaf]);
  expect(resolveCategory(p.category, p.bsr)).toMatchObject({
    nav: expected,
    ranked: [expected],
    conflict: false,
    automatic: expected,
  });
});
it("商品详情表缺少导航时使用 BSR，多排名同类去重", () => {
  const p = sample(
    `<table id="productDetails_detailBullets_sections1"><tr><th>Best Sellers Rank</th><td>#400 in ${fashion}<br>#1 in Women's Yoga Socks<br>#78 in Women's Athletic Socks</td></tr></table>`,
  );
  expect(p.bsr).toHaveLength(3);
  expect(resolveCategory("", p.bsr)).toEqual({
    nav: "",
    ranked: ["服装配饰"],
    automatic: "服装配饰",
    conflict: false,
  });
  expect(guardVariant({ ...p, asin: "B000000002" }, p).bsr).toEqual([]);
});
it("不从推荐区或外部插件的排名推断收费类目", () => {
  const p = sample(
    '<div id="carousel"><li>Best Sellers Rank: #13 in Beauty</li></div><div id="prodDetails"><table><tr><th>Sales</th><td>#23 in Toys & Games</td></tr></table></div>',
  );
  expect(p.bsr).toEqual([]);
  expect(resolveCategory(fashion, p.bsr).automatic).toBe("");
});
it("粗粒度服饰部门不能覆盖具体子类目", () => {
  expect(
    resolveCategory(fashion + " › Women › Shoes", [fashion]).automatic,
  ).toBe("鞋靴");
  expect(resolveCategory("", [fashion]).automatic).toBe("");
});
it("BSR 子类目间冲突和跨来源冲突都不盲选费表", () => {
  expect(
    resolveCategory("", [fashion, "Men's Socks", "Women's Earrings"]),
  ).toMatchObject({ conflict: true, automatic: "" });
  expect(
    resolveCategory(fashion + " › Women's Jewelry", [
      fashion,
      "Women's Athletic Socks",
    ]),
  ).toMatchObject({ conflict: true, automatic: "" });
});
it.each([
  ["Baby Products › Breast Pumps", "母婴"],
  ["Sports & Outdoors › Cycling › Bike Pumps", "运动户外"],
  ["Sports & Outdoors › Boating › Life Jackets", "运动户外"],
  [fashion + " › Women's Pumps", "鞋靴"],
  [fashion + " › Jewelry Boxes", ""],
  [fashion + " › Watches › Watch Bands", ""],
])("服饰同名及配件不跨类套价 %s", (name, expected) =>
  expect(resolveCategory(name).automatic).toBe(expected),
);
