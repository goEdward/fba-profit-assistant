import { it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { extract } from "../src/extraction/amazon";
import { guardVariant } from "../src/sidepanel/useProduct";
import { productKey } from "../src/storage/model";
const doc = (html: string, url = "https://www.amazon.com/item/dp/B000000001") =>
  new JSDOM(html, { url }).window.document;
const bullet = (k: string, v: string) =>
  '<div id="detailBullets_feature_div"><li><b>' +
  k +
  " :</b> " +
  v +
  "</li></div>";
it.each([
  ["1 pound", 0.45359237],
  ["2 oz", 0.05669904625],
  ["300 grams", 0.3],
  ["1.8 kilograms", 1.8],
])("单位 %s", (str, v) => {
  const s = extract(
    doc(bullet("Package Dimensions", "10 x 4 x 1 inches; " + str)),
  )!.specs;
  expect(s.l).toBeCloseTo(25.4);
  expect(s.kg).toBeCloseTo(v);
});
it("表格、包装与产品隔离", () => {
  const s = extract(
    doc(
      '<table id="productDetails_techSpec_section_1"><tr><th>Item Package Dimensions L x W x H</th><td>22 x 11 x 2 cm</td></tr><tr><th>Item Weight</th><td>56 g</td></tr></table>',
    ),
  )!;
  expect(s.specs).toEqual({ l: 22, w: 11, h: 2, itemKg: 0.056 });
  expect(
    extract(doc(bullet("Product Dimensions", "5 x 4 x 3 inches; 8 oz")))!.specs
      .kg,
  ).toBeUndefined();
});
it("结构化有效报价，忽略错误 SKU、划线、订阅", () => {
  const html =
    '<script type="application/ld+json">' +
    JSON.stringify({
      "@type": "Product",
      sku: "B000000001",
      offers: {
        "@type": "Offer",
        price: 14,
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
      },
    }) +
    '</script><div id="corePrice_feature_div"><s class="a-price"><span class="a-offscreen">$23</span></s><div id="sns-base-price"><style>body{color:red}</style><span class="a-price"><span class="a-offscreen">$11</span></span></div></div>';
  const a = extract(doc(html))!;
  expect(a.price).toBe(14);
  expect(a.notes).toContain("订阅 · $11");
  expect(
    extract(doc(html.replace("B000000001", "B000000002")))!.price,
  ).toBeUndefined();
});
it("多价、区间、缺失、非商品页、境外", () => {
  expect(
    extract(doc('<div id="priceblock_ourprice">$8 - $11</div>'))!.price,
  ).toBeUndefined();
  expect(
    extract(
      doc(
        '<div id="priceblock_ourprice">$8</div><div id="priceblock_primeprice">$7</div>',
      ),
    )!.price,
  ).toBeUndefined();
  expect(extract(doc("", "https://amazon.com/s?k=abc"))).toBeNull();
  expect(extract(doc("", "https://amazon.de/dp/B000000001"))!.currency).toBe(
    "EUR",
  );
  expect(extract(doc("", "https://evilamazon.com/dp/B000000001"))).toBeNull();
});
it("当前子体优先、旧规格隔离、存储键隔离", () => {
  const d = doc(
    '<input id="ASIN" value="B000000001"><span id="price_inside_buybox">$9.99</span>' +
      bullet("Package Dimensions", "10 x 4 x 2 inches; 2 oz"),
  );
  const a = extract(d)!;
  d.querySelector("input")!.value = "B000000002";
  const b = guardVariant(extract(d)!, a);
  expect(b.asin).toBe("B000000002");
  expect(b.price).toBeUndefined();
  expect(b.specs).toEqual({});
  expect(productKey("US", b.asin)).not.toBe(productKey("US", a.asin));
  expect(productKey("DE", b.asin)).not.toBe(productKey("US", b.asin));
});
it("识别美站内联颜色和尺寸变体", () => {
  const d = doc(
    '<span id="inline-twister-expanded-dimension-text-color_name"> black, amber </span><span id="inline-twister-expanded-dimension-text-size_name">4 Pack</span>',
  );
  expect(extract(d)?.variant).toBe("black, amber / 4 Pack");
});
it("旧标题未刷新时仅使用已选且 ASIN 匹配的色卡", () => {
  const d = doc(`<input id="ASIN" value="B08XVXQ3GK">
 <div id="inline-twister-row-color_name">
 <span id="inline-twister-expanded-dimension-text-color_name">off white</span>
 <ul><li data-asin="B08XVVJ992"><input role="radio" aria-checked="false"><img alt="off white"></li>
 <li data-asin="B08XVXQ3GK"><input role="radio" aria-checked="true"><img alt="Jelly light pink"></li></ul>
 </div>`);
  expect(extract(d)?.variant).toBe("Jelly light pink");
  d.querySelector<HTMLInputElement>("#ASIN")!.value = "B08XVVJ992";
  expect(extract(d)?.variant).toBe("");
});
it.each(["USD8.59", "8,59 €", "€8.59", "EUR 8,59"])(
  "德国站仅预览实际显示货币 %s",
  (v) => {
    const a = extract(
      doc(
        `<div id="corePrice_feature_div"><span class="a-price apex-pricetopay-value"><span class="a-offscreen">${v}</span></span><span class="a-price apex-priceperunit-value"><span class="a-offscreen">USD17.18</span></span></div>`,
        "https://www.amazon.de/dp/B008YETL18",
      ),
    )!;
    expect(a.displayPrice).toBe(v.replace("USD8", "USD 8"));
    expect(a.currency).toBe("EUR");
    expect(a.price).toBeUndefined();
  },
);
it("德国站分离商品、销售包装和变体的显示价", () => {
  const a = extract(
    doc(
      bullet("Verpackungsabmessungen", "11,2 x 4,5 x 1,7 cm; 210 Gramm") +
        bullet("Artikelgewicht", "0,15 Kilogramm") +
        '<div id="price_inside_buybox">8,99 €</div>',
      "https://www.amazon.de/dp/B000000001",
    ),
  )!;
  expect(a.specs).toMatchObject({
    l: 11.2,
    w: 4.5,
    h: 1.7,
    kg: 0.21,
    itemKg: 0.15,
  });
  expect(
    guardVariant({ ...a, asin: "B000000002" }, a).displayPrice,
  ).toBeUndefined();
});
it("德国站不读取区间价、会员价和缺货价", () => {
  for (const v of [
    '<div id="corePrice_feature_div">8,99 € bis 9,99 €</div>',
    '<div id="priceblock_primeprice">€8.99</div>',
    '<div id="availability">Derzeit nicht verfügbar</div>',
  ]) {
    expect(
      extract(
        doc(
          v + '<div id="price_inside_buybox">€8.99</div>',
          "https://www.amazon.de/dp/B000000001",
        ),
      )?.displayPrice,
    ).toBeUndefined();
  }
});
