import { it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { extract } from "../src/extraction/amazon";
import { guardVariant, variantTracker, mergeRefreshedVariant } from "../src/sidepanel/useProduct";
import { quote } from "../src/calculations/profit";
import { builtin } from "../src/rates";
import { productKey, base, defaults } from "../src/storage/model";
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
it("德国站跨币种展示 USD 时保留显示价且不误填欧元数值", () => {
  const a = extract(
    doc(
      `<div id="corePrice_feature_div"><span class="a-price apex-pricetopay-value"><span class="a-offscreen">USD8.59</span></span><span class="a-price apex-priceperunit-value"><span class="a-offscreen">USD17.18</span></span></div>`,
      "https://www.amazon.de/dp/B008YETL18",
    ),
  )!;
  expect(a.displayPrice).toBe("USD 8.59");
  expect(a.currency).toBe("EUR");
  expect(a.price).toBeUndefined();
});
it.each(["8,59 €", "€8.59", "EUR 8,59"])(
  "德国站同币种 EUR 价格解析 %s",
  (v) => {
    const a = extract(
      doc(
        `<div id="corePrice_feature_div"><span class="a-price apex-pricetopay-value"><span class="a-offscreen">${v}</span></span><span class="a-price apex-priceperunit-value"><span class="a-offscreen">€17.18</span></span></div>`,
        "https://www.amazon.de/dp/B008YETL18",
      ),
    )!;
    expect(a.displayPrice).toBe(v);
    expect(a.currency).toBe("EUR");
    expect(a.price).toBe(8.59);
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

it.each([
  ["1 lb 8 oz", 0.680388555],
  ["1 kg 200 g", 1.2],
  ["1 lb (16 oz)", 0.45359237],
  ["1 lb (2 kg)", undefined],
  ["1 lb / 8 oz", undefined],
] as const)("复合重量 %s", (v, w) => {
  const p = extract(doc(bullet("Package Weight", v)))!;
  if (w === undefined) expect(p.specs.kg).toBeUndefined();
  else expect(p.specs.kg).toBeCloseTo(w, 8);
});
it("隐藏的旧购买框和价格不能抢占已选子体", () => {
  const p = extract(
    doc(`<input id=ASIN value=B000000001>
 <div style="display:none"><form id=buybox><input name=ASIN value=B000000001></form><span id=newBuyBoxPrice>$25</span></div>
 <form id=addToCart><input type=hidden name=ASIN value=b000000002></form>
 <div id=twister><li class=swatchSelect data-asin=B000000002></li></div>
 <div id=corePrice_feature_div><span class=a-price><span class=a-offscreen>$12.99</span></span></div>`),
  )!;
  expect(p).toMatchObject({
    asin: "B000000002",
    conflict: false,
    price: 12.99,
    source: { asin: "购买框 ASIN" },
  });
});
it("价格规格先变、购买框和色卡错位、地址不变、同价刷新、来回切换", () => {
  const d = doc(
    `<form id=addToCart><input name=ASIN value=B000000001></form>
 <div id=twister><li class=swatchSelect data-asin=B000000001></li></div>
 <span id=newBuyBoxPrice>$25</span>` + bullet("Package Weight", "1 lb"),
  );
  const track = variantTracker(),
    read = (t: number) => track(extract(d)!, t);
  const price = d.querySelector("span")!,
    box = d.querySelector("input")!,
    card = d.querySelector("li")!;
  expect(read(0)?.price).toBe(25);
  price.textContent = "$12";
  d.querySelector("#detailBullets_feature_div li")!.textContent =
    "Package Weight: 2 lb";
  expect(read(100)).toBeUndefined();
  expect(read(2000)).toBeUndefined();
  card.dataset.asin = "B000000002";
  expect(read(2200)).toBeUndefined();
  box.value = "B000000002";
  expect(read(2300)).toBeUndefined();
  expect(read(2700)).toMatchObject({
    asin: box.value,
    price: 12,
    specs: { kg: 0.90718474 },
  });
  card.dataset.asin = box.value = "B000000001";
  expect(read(3000)).toBeUndefined();
  expect(read(3400)?.price).toBeUndefined();
  price.textContent = "$12";
  expect(read(3800)?.price).toBe(12);
  expect(read(4200)?.specs.kg).toBeUndefined();
});
it("ASIN 先变，价格和规格晚到，可在父级地址恢复", () => {
  const d = doc(
    `<form id=addToCart><input name=ASIN value=B000000001></form>
 <div id=twister><li class=swatchSelect data-asin=B000000001></li></div>
 <span id=newBuyBoxPrice>$25</span>` + bullet("Package Weight", "1 lb"),
  );
  const track = variantTracker(),
    read = (t: number) => track(extract(d)!, t);
  read(0);
  d.querySelector("input")!.value = d.querySelector("li")!.dataset.asin =
    "B000000002";
  expect(read(20)).toBeUndefined();
  expect(read(400)?.price).toBeUndefined();
  d.querySelector("span")!.textContent = "$12";
  d.querySelector("#detailBullets_feature_div li")!.textContent =
    "Package Weight: 2 lb";
  expect(read(900)).toMatchObject({
    asin: "B000000002",
    price: 12,
    specs: { kg: 0.90718474 },
  });
  d.querySelector("form")!.remove();
  d.querySelector("#twister")!.remove();
  expect(read(1700)).toBeUndefined();
});
it("连续点击 A、B、C 时不沿用未稳定的 B 报价", () => {
  const d = doc(
    "<input id=ASIN value=B000000001><span id=newBuyBoxPrice>$10</span>",
  );
  const track = variantTracker(),
    read = (t: number) => track(extract(d)!, t);
  expect(read(0)?.price).toBe(10);
  d.querySelector("input")!.value = "B000000002";
  d.querySelector("span")!.textContent = "$12";
  expect(read(100)).toBeUndefined();
  d.querySelector("input")!.value = "B000000003";
  expect(read(200)).toBeUndefined();
  expect(read(600)?.price).toBeUndefined();
  d.querySelector("span")!.textContent = "$14";
  expect(read(700)?.price).toBe(14);
});
it.each(["1 lb 8 oz", "1.5 lb", "24 oz"])(
  "包装重量 %s 对应相同的配送费和采购上限",
  (w) => {
    const { specs } = extract(
      doc(bullet("Package Dimensions", "8 x 6 x 1 inches; " + w)),
    )!;
    const s = { ...defaults(), days: 0 };
    const result = quote(
      {
        ...base(),
        date: "2026-12-20",
        price: 19.99,
        cat: "家居厨房",
        ...specs,
        unitFreight: { sea: 2 },
      },
      s,
      builtin,
      s.routes[0],
      7,
    );
    expect(result.fba).toBe(5.93);
    expect(result.cap(30)).toBe(29.94);
  },
);
it("价格先变且 ASIN 长时间未更新时不会按旧子体提交", () => {
  const d = doc(
    "<input id=ASIN value=B000000001><div id=twister></div><span id=newBuyBoxPrice>$10</span>",
  );
  const track = variantTracker(),
    read = (t: number) => track(extract(d)!, t);
  read(0);
  d.querySelector("span")!.textContent = "$12";
  expect(read(100)).toBeUndefined();
  expect(read(7000)).toBeUndefined();
  d.querySelector("input")!.value = "B000000002";
  expect(read(7100)).toBeUndefined();
  expect(read(7500)?.price).toBe(12);
});
it("缺少购买框时仅允许明确确认当前稳定报价", () => {
  const d = doc(
    "<input id=ASIN value=B000000001><div id=twister></div><span id=newBuyBoxPrice>$25</span>",
  );
  let offered = 0;
  const track = variantTracker((p) => {
    offered = p.price!;
  });
  track(extract(d)!, 0);
  d.querySelector("span")!.textContent = "$12";
  const p = extract(d)!;
  expect(track(p, 100)).toBeUndefined();
  expect(track(p, 2000)).toBeUndefined();
  expect(offered).toBe(12);
  const signature = JSON.stringify([
    p.market,
    p.asin,
    p.path,
    p.variant,
    p.price,
    p.displayPrice,
    p.specs,
  ]);
  expect(track({ ...p, conflict: true }, 2100, signature)).toBeUndefined();
  expect(track(p, 2200)).toBeUndefined();
  expect(track(p, 4000, signature)?.price).toBe(12);
});
it("包装冲突在两种顺序均隔离，单位等价、隐藏行和净重不误报", () => {
  const a = bullet("Package Dimensions", "10 x 8 x 2 inches; 0.5 lb");
  const b = bullet("Package Dimensions", "16 x 12 x 4 inches; 3 lb");
  for (const html of [a + b, b + a]) {
    const p = extract(doc(html))!;
    expect(p.packageConflicts).toEqual(["l", "w", "h", "kg"]);
    expect(p.specs).toEqual({});
    expect(mergeRefreshedVariant(p, extract(doc(a))!).specs).toEqual({});
    const empty = extract(doc(""))!;
    expect(mergeRefreshedVariant(empty, p).packageConflicts).toEqual(p.packageConflicts);
    // A later unambiguous live measurement supersedes a cached conflict.
    expect(mergeRefreshedVariant(extract(doc(a))!, p).packageConflicts).toEqual([]);
  }
  const equivalent = bullet("Package Dimensions", "20.32 cm x 25.4 cm x 5.08 cm; 227 g");
  const valid = extract(doc(a + equivalent + "<div hidden>" + b + "</div>" + bullet("Item Weight", "1 oz")))!;
  expect(valid.packageConflicts).toEqual([]);
  expect(valid.specs.l).toBeCloseTo(25.4);
  expect(extract(doc(equivalent))!.specs.w).toBeCloseTo(25.4);
  const dual = (cm: string) => extract(doc(bullet("Package Dimensions", "10 x 8 x 2 in (" + cm + " cm); 8 oz")))!;
  expect(dual("25.4 x 20.32 x 5.08").packageConflicts).toEqual([]);
  expect(dual("40 x 30 x 20").packageConflicts).toEqual(["l", "w", "h"]);
  expect(extract(doc(a + bullet("Package Weight", "3 lb")))!.packageConflicts).toEqual(["kg"]);
});

it("包装重量有歧义时不回退为净重估算", () => {
  const d = doc(
    bullet("Package Weight", "1 lb / 20 oz") + bullet("Item Weight", "5 oz"),
  );
  const p = extract(d)!;
  expect(p.specs).toEqual({});
  expect(p.notes.join()).toContain("请确认重量");
});
it("已确认同一变体时，原地降价稳定后恢复测算", () => {
  const d = doc(
    "<form id=addToCart><input name=ASIN value=B000000001></form><div id=twister><li class=swatchSelect data-asin=B000000001></li></div><span id=newBuyBoxPrice>$25</span>",
  );
  const track = variantTracker();
  track(extract(d)!, 0);
  d.querySelector("span")!.textContent = "$12";
  expect(track(extract(d)!, 100)).toBeUndefined();
  expect(track(extract(d)!, 2000)?.price).toBe(12);
});
it("排除隐藏包装行和列表", () => {
  const d = doc(
    '<table id=productDetailsTable><tr hidden><th>Package Weight</th><td>2 lb</td></tr></table><div style="display:none">' +
      bullet("Package Weight", "1 lb") +
      "</div>" +
      bullet("Package Weight", "450 grams"),
  );
  expect(extract(d)?.specs.kg).toBe(0.45);
});
it("多维变体和页面附加加购表单不误报变体冲突，但仍捕获真实切换滞后", () => {
  const d = doc(
    `<form id=addToCart><input type=hidden name=ASIN value=B000BLACKL></form>
     <div id=fbt><form action="/gp/product/handle-buy-box/add-to-cart"><input type=hidden name=ASIN value=B000ACCESS></form></div>
     <div id=twister>
       <div id=variation_color_name><li class=swatchSelect data-defaultasin=B000BLACKS></li></div>
       <div id=variation_size_name><li class=swatchSelect data-asin=B000BLACKL></li></div>
     </div>
     <span id=newBuyBoxPrice>$29.99</span>`,
    "https://www.amazon.com/dp/B000BLACKL",
  );
  const ok = extract(d)!;
  expect(ok.conflict).toBe(false);
  expect(ok.asin).toBe("B000BLACKL");
  expect(ok.confirmedSelection).toBe(true);
  // 双维都切换后的组合子体：URL 与购买框已一致，各维度仍保留初始代表 ASIN
  const comboDoc = doc(
    `<form id=addToCart><input type=hidden name=ASIN value=B000COMBO1></form>
     <div id=twister>
       <div id=inline-twister-row-color_name><li class=swatchSelect data-asin=B000BLACKS></li></div>
       <div id=inline-twister-row-size_name><li class=swatchSelect data-asin=B000SIZESM></li></div>
     </div>
     <span id=newBuyBoxPrice>$28.99</span>`,
    "https://www.amazon.com/dp/B000COMBO1?th=1&psc=1",
  );
  const combo = extract(comboDoc)!;
  expect(combo.conflict).toBe(false);
  expect(combo.asin).toBe("B000COMBO1");
  expect(combo.confirmedSelection).toBe(true);
  d.querySelector<HTMLInputElement>("#addToCart input")!.value = "B000OLDOLD";
  expect(extract(d)!.conflict).toBe(true);
});
it("支持通过 DOMParser/显式 URL 解析子体 HTML 并合并未刷新的变体规格", () => {
  const first = doc(
    `<input id=ASIN value=B000000001><span id=newBuyBoxPrice>$28.99</span>${bullet("Package Dimensions", "11.34 x 10.12 x 3.54 inches; 1.48 pounds")}`,
    "https://www.amazon.com/dp/B000000001",
  );
  const old = extract(first)!;
  first.querySelector<HTMLInputElement>("#ASIN")!.value = "B000000002";
  const guarded = guardVariant(extract(first)!, old);
  expect(guarded.specs.kg).toBeUndefined();
  expect(guarded.notes.some((n) => n.startsWith("变体切换"))).toBe(true);

  const parsed = new JSDOM(
    `<form id=addToCart><input type=hidden name=ASIN value=B000000002></form>
     <span id=newBuyBoxPrice>$26.99</span>
     ${bullet("Package Dimensions", "9 x 6 x 1 inches; 1 lb 8 oz")}`,
  ).window.document;
  const fetched = extract(parsed, "https://www.amazon.com/dp/B000000002?th=1&psc=1")!;
  expect(fetched.asin).toBe("B000000002");
  expect(fetched.price).toBe(26.99);
  expect(fetched.specs.kg).toBeCloseTo(0.680389, 5);

  const merged = mergeRefreshedVariant(guarded, fetched);
  expect(merged.price).toBe(26.99);
  expect(merged.specs.kg).toBeCloseTo(0.680389, 5);
  expect(merged.notes.some((n) => n.startsWith("变体切换"))).toBe(false);

  // ASIN 不匹配时拒绝合并
  const wrong = extract(
    doc(`<form id=addToCart><input type=hidden name=ASIN value=B000000003></form>`, "https://www.amazon.com/dp/B000000003"),
  )!;
  expect(mergeRefreshedVariant(guarded, wrong).specs.kg).toBeUndefined();
});
it("支持 Product information 折叠 Measurements 与 Product details Voyager Northstar 布局及米/英尺单位", () => {
  // 1) Product information -> Measurements (collapsed .a-expander-content) with 23"L x 23"W x 23"H
  const infoDoc = doc(
    `<div id="prodDetails">
       <div id="productDetails_expanderSectionTables">
         <div class="a-expander-content a-expander-extend-content" style="display:none">
           <table class="prodDetTable">
             <tr><th>Item Dimensions L x W x H</th><td>23"L x 23"W x 23"H</td></tr>
             <tr><th>Item Weight</th><td>5.9 ounces</td></tr>
           </table>
         </div>
       </div>
     </div>`,
  );
  const info = extract(infoDoc)!;
  expect(info.specs.iteml).toBeCloseTo(23 * 2.54, 4);
  expect(info.specs.itemw).toBeCloseTo(23 * 2.54, 4);
  expect(info.specs.itemh).toBeCloseTo(23 * 2.54, 4);
  expect(info.specs.itemKg).toBeCloseTo((5.9 / 16) * 0.45359237, 6);

  // 2) Product details (Voyager Northstar BTF + Side Sheet with .aok-hidden & inherited visibility:hidden)
  const fashionDoc = doc(
    `<div id="voyagerNorthstarBTF">
       <div class="voyager-ns-desktop-expander-container aok-hidden">
         <div id="item_details">
           <table class="voyager-ns-desktop-table">
             <tr><th>Item Weight</th><td>2.4 ounces</td></tr>
             <tr><th>Best Sellers Rank</th><td>#1 in Clothing, Shoes &amp; Jewelry (See Top 100 in Clothing, Shoes &amp; Jewelry) #1 in Men's Skullies &amp; Beanies</td></tr>
           </table>
         </div>
       </div>
     </div>
     <div id="voyager-ns-desktop-side-sheet-container" class="a-section aok-hidden" style="visibility:hidden">
       <table class="prodDetTable">
         <tr><th>Item Dimensions</th><td>7.87 x 7.87 x 1.97 inches</td></tr>
         <tr hidden><th>Package Weight</th><td>9 pounds</td></tr>
       </table>
     </div>`,
  );
  const fashion = extract(fashionDoc)!;
  expect(fashion.specs.iteml).toBeCloseTo(7.87 * 2.54, 4);
  expect(fashion.specs.itemw).toBeCloseTo(7.87 * 2.54, 4);
  expect(fashion.specs.itemh).toBeCloseTo(1.97 * 2.54, 4);
  expect(fashion.specs.itemKg).toBeCloseTo((2.4 / 16) * 0.45359237, 6);
  expect(fashion.specs.kg).toBeUndefined(); // <tr hidden> inside side sheet is still excluded
  expect(fashion.bsr).toEqual(["Clothing, Shoes & Jewelry", "Men's Skullies & Beanies"]);

  // 3) Metres (DE kitchen sheet) + Item Display Dimensions 3D upgrade + malformed 4D ignored + feet/inch mix
  const deMetres = extract(
    doc(
      `<div id="prodDetails">
         <div class="a-expander-content" style="display:none">
           <table>
             <tr><th>Item Dimensions L x W</th><td>2L x 1.8W metres</td></tr>
             <tr><th>Item Display Dimensions</th><td>2 x 1.8 x 0.35 metres</td></tr>
             <tr><th>Item Weight</th><td>710 g</td></tr>
           </table>
         </div>
       </div>`,
      "https://www.amazon.de/dp/B07BFVKFTK",
    ),
  )!;
  expect(deMetres.specs).toMatchObject({ iteml: 200, itemw: 180, itemh: 35, itemKg: 0.71 });

  const bad4D = extract(
    doc(
      `<div id="prodDetails"><table>
         <tr><th>Item Display Dimensions</th><td>7.5 x 3.5 x 3.4 x 10.5 centimetres</td></tr>
         <tr><th>Item Dimensions</th><td>10.6 x 3.2 x 7.4 centimetres</td></tr>
       </table></div>`,
      "https://www.amazon.co.uk/dp/B087KLKN7T",
    ),
  )!;
  expect(bad4D.specs).toMatchObject({ iteml: 10.6, itemw: 3.2, itemh: 7.4 });

  const mixedFeet = extract(
    doc(
      `<div id="prodDetails"><table>
         <tr><th>Item Dimensions L x W x Th</th><td>6'L x 4'W x 0.5"Th</td></tr>
       </table></div>`,
    ),
  )!;
  expect(mixedFeet.specs.iteml).toBeCloseTo(6 * 30.48, 4);
  expect(mixedFeet.specs.itemw).toBeCloseTo(4 * 30.48, 4);
  expect(mixedFeet.specs.itemh).toBeCloseTo(0.5 * 2.54, 4);

  // 4) Product facts grid (.product-facts-detail)
  const facts = extract(
    doc(
      `<div id="productFactsDesktop_feature_div">
         <div class="product-facts-detail">
           <div class="a-col-left">Item Weight</div>
           <div class="a-col-right">8 ounces</div>
         </div>
       </div>`,
    ),
  )!;
  expect(facts.specs.itemKg).toBeCloseTo(0.5 * 0.45359237, 6);
});
