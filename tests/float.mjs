import { connect } from "./mockStorage.mjs";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const { window: w } = new JSDOM(
  `<input id=ASIN value=B08XVVJ992><div id=wayfinding-breadcrumbs_feature_div>Beauty &amp; Personal Care › Hair Accessories</div><span id=price_inside_buybox>$6.99</span><div id=detailBullets_feature_div><ul><li>Package Dimensions : 5.04 x 4.61 x 2.24 inches; 4.16 ounces</li></ul></div>`,
  {
    url: "https://www.amazon.com/dp/B08XVVJ992",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
let root,
  closed = false;
const attach = w.Element.prototype.attachShadow;
w.Element.prototype.attachShadow = function (...args) {
  return (root = attach.apply(this, args));
};
const data = {
  "item:US:B08XVVJ992": { date: "2026-12-20", kg: 0.2, approx: ["kg"] },
};
w.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      if (m.kind === "fx")
        return { rate: 6.7, date: "2026-12-20", updated: Date.now() };
      if (m.kind === "rates") return { ocean: 20, air: 80 };
      if (m.kind === "close") closed = true;
    },
  },
  storage: {
    local: {
      get: async () => data,
      set: async (v) => Object.assign(data, v),
      remove: async (k) => delete data[k],
    },
  },
};
connect(w);
w.eval(readFileSync("dist/floating.js", "utf8"));
await wait(220);
w.eval(readFileSync("dist/floating.js", "utf8"));
assert.equal(w.document.querySelectorAll("[data-fpa-instance]").length, 1);
const find = (s) => root.querySelector(s),
  cards = () =>
    [...root.querySelectorAll(".cards b")].map((e) => e.textContent);
const change = async (el, val) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(
    el,
    String(val),
  );
  el.dispatchEvent(
    new w.Event(el.tagName === "SELECT" ? "change" : "input", {
      bubbles: true,
    }),
  );
  await wait(25);
};
const grams = () => find('[aria-label="包装毛重（克）"]');
const before = cards();
assert.equal(find("select").value, "美容健康");
assert.equal(before.length, 3);
assert(!before.includes("—"), find("main").textContent);
const [buy, sea, air] = root.querySelectorAll(".trio input");
assert.equal(sea.placeholder, "¥2.84");
assert.equal(air.placeholder, "¥11.37");
assert.equal(find(".flags input").placeholder, "$0.40");
await change(buy, 3);
assert.match(find(".profits").textContent, /海运利润.*%.*空运利润.*%/);
const pf = find(".profits").textContent;
assert.match(pf, /海运利润¥[0-9.]+\$[0-9.]+.*空运利润¥[0-9.]+\$[0-9.]+/);
await change(buy, 100);
assert.match(find(".profits").textContent, /−¥[0-9.]+−\$[0-9.]+/);
await change(buy, 3);
assert.equal(find(".profits").textContent, pf);
assert.equal(root.querySelectorAll(".seasonStrip span").length, 3);
assert.match(
  find('.seasonStrip [data-active="true"]').textContent,
  /26年旺季.*3.51/,
);

assert.equal(grams().value, "");
assert.equal(grams().placeholder, "117.934");
await change(grams(), 320);
assert.equal(data["item:US:B08XVVJ992"].kg, 0.32);
assert.equal(sea.placeholder, "¥6.40");
assert.equal(air.placeholder, "¥25.60");
assert.notDeepEqual(cards(), before);
assert.notEqual(find(".profits").textContent, pf);
assert.match(find(".weightReset").textContent, /117.934/);
assert(!find(".dispatchToggle").textContent.includes("$3.51"));
await change(grams(), 0);
assert(cards().every((v) => v === "—"));
assert.equal(data["item:US:B08XVVJ992"].kg, 0.32);
await change(grams(), 320.25);
assert.equal(data["item:US:B08XVVJ992"].kg, 0.32025);
find(".weightReset button").click();
await wait(40);
assert.equal(data["item:US:B08XVVJ992"].kg, undefined);
assert.deepEqual(cards(), before);
assert.equal(find(".profits").textContent, pf);

await change(sea, 0);
assert.notDeepEqual(cards(), before);
assert.equal(cards()[1], before[1]);
assert.notEqual(find(".profits").textContent, pf);
await change(sea, "");
assert.deepEqual(cards(), before);
await change(air, 4);
assert.notEqual(cards()[1], before[1]);
await change(air, "");
await change(find(".flags input"), 0);
assert.notEqual(cards()[0], before[0]);
await change(find(".flags input"), "");
assert.deepEqual(cards(), before);
await change(find("select"), "玩具游戏");
assert.notDeepEqual(cards(), before);
await change(find("select"), "");
assert.deepEqual(cards(), before);
const badge = () => find(".dispatchToggle").textContent;
assert.match(badge(), /3.51.*普通 · 低价/);
find(".dispatchToggle").click();
await wait(30);
assert.equal(root.querySelectorAll(".seasonRow").length, 5);
assert.match(find(".dispatchBody").textContent, /计费档 >4 至 8 oz/);
assert.match(
  find('.seasonRow[data-active="true"]').textContent,
  /26.10.15–27.01.14.*3.39.*0.12.*3.51/,
);
assert.deepEqual(cards(), before);
await change(find(".quickrow select"), "服装配饰");
assert.match(badge(), /4.14.*服装 · 低价/);
assert.match(
  find(".dispatch table tbody").textContent,
  /9.99.*4.14.*10.00.*4.99/,
);
await change(find(".quickrow input"), 10);
assert.match(badge(), /4.99.*服装 · 常规/);
await change(find(".quickrow input"), "");
await change(find(".dispatch select"), "normal");
assert.match(badge(), /3.51.*普通 · 低价.*指定/);
await change(find(".dispatch select"), "auto");
await change(find(".dispatch input"), 0);
assert.match(badge(), /0.00.*手填/);
assert(!find(".dispatch table"));
assert(!find('.seasonStrip [data-active="true"]'));
assert(!find('.seasonRow[data-active="true"]'));
assert.match(find(".seasonList").textContent, /已采用手填/);
await change(find(".dispatch input"), "");
assert.match(badge(), /4.14.*服装/);
find(".dispatchToggle").click();
await wait(30);
await change(find(".quickrow select"), "");
assert.deepEqual(cards(), before);
await change(buy, "");
assert(!find(".profits"));
const rank = w.document.createElement("li");
rank.textContent =
  "Best Sellers Rank: #12 in Clothing, Shoes & Jewelry #9 in Women's Socks";
w.document.querySelector("#detailBullets_feature_div ul").append(rank);
await wait(800);
assert.match(
  find(".classification.mismatch").textContent,
  /类目冲突.*请选收费类目/,
);
assert.equal(find(".quickrow select").value, "");
assert(cards().every((v) => v === "—"));
await change(find(".quickrow select"), "美容健康");
assert.deepEqual(cards(), before);
assert.match(find(".classification").textContent, /已手选美容健康/);
find(".dispatchToggle").click();
await wait(30);
await change(find(".dispatch select"), "normal");
await change(find(".quickrow select"), "服装配饰");
assert.equal(find(".dispatch select").value, "normal");
await change(find(".dispatch select"), "auto");
assert.match(badge(), /服装 · 低价/);
find(".dispatchToggle").click();
await wait(25);
await change(find(".quickrow select"), "");
rank.remove();
await wait(800);
assert.deepEqual(cards(), before);
find(".help").click();
await wait(25);
assert.match(find("main").textContent, /发货计划/);
find("[title=最小化]").click();
await wait(25);
assert(find("main.mini"));
find("[title=展开]").click();
await wait(25);
w.document.querySelector("li").textContent =
  "Product Dimensions : 5.04 x 4.61 x 2.24 inches; 4.16 ounces";
await wait(850);
assert.equal(find(".packHelp > .line button"), null);
assert.match(find("main").textContent, /长、宽、高、毛重按商品自身规格估算/);
assert.equal(sea.placeholder, "¥2.84");
assert.equal(air.placeholder, "¥11.37");
assert.equal(find(".flags input").placeholder, "$0.40");
assert.match(badge(), /3.51/);
assert.equal(data["item:US:B08XVVJ992"].kg, undefined);
assert.deepEqual(cards(), before);
await change(grams(), 400);
assert.equal(find(".flags input").placeholder, "$0.50");
assert.equal(air.placeholder, "¥32.00");
await change(grams(), "");
assert.equal(find(".flags input").placeholder, "$0.40");
await change(find(".flags input"), 0);
assert.notDeepEqual(cards(), before);
await change(find(".flags input"), "");
assert.deepEqual(cards(), before);
[...root.querySelectorAll("button")]
  .find((e) => e.textContent === "取消估算")
  .click();
await wait(35);
assert(cards().includes("—"));
assert.match(find("main").textContent, /还缺包装长、宽、高、毛重/);
assert.equal(find(".packHelp input").value, "");
find(".packHelp > .line button").click();
await wait(40);
assert.deepEqual(cards(), before);
// Restoring estimates must keep L/W/H inputs visible and hide the restore button until customized again.
assert.equal(root.querySelectorAll(".packHelp input").length, 3);
assert.equal(find(".packHelp > .line button"), null);
assert.equal(find(".packHelp input").value, "12.8016");
await change(find(".packHelp input"), 20);
assert.equal(find(".packHelp > .line button")?.textContent, "恢复估算");
find(".packHelp > .line button").click();
await wait(40);
assert.equal(find(".packHelp > .line button"), null);
assert.equal(root.querySelectorAll(".packHelp input").length, 3);
assert.equal(find(".packHelp input").value, "12.8016");
assert.deepEqual(cards(), before);
find("[title=关闭浮窗]").click();
await wait(25);
assert(closed && !w.document.querySelector("[data-fpa-instance]"));
// Replay an installation initialized by 1.0.0/1.0.1 with stored quotes.
// Changing a single item dimension must not discard the other two.
const oldConfig = data["config:US"];
oldConfig.allowItemEstimate = false;
delete oldConfig.estimatePreferenceSet;
delete data["item:US:B08XVVJ992"].itemEstimate;
const reopen = async () => {
  w.eval(readFileSync("dist/floating.js", "utf8"));
  await wait(200);
};
const close = async () => {
  find("[title=关闭浮窗]").click();
  await wait(40);
};
const clickText = async (name) => {
  const button = [...root.querySelectorAll("button")].find(
    (b) => b.textContent === name,
  );
  assert(button, name);
  button.click();
  await wait(40);
};
await reopen();
assert.deepEqual(cards(), before);
assert.match(find("main").textContent, /按商品自身规格估算/);
assert.equal(find(".flags input").placeholder, "$0.40");
await clickText("包装、费用与明细 ›");
const length = find(".grid.four input");
await change(length, 16);
assert.deepEqual(
  cards().map((a) => a === "—"),
  [false, false, false],
);
assert.match(find("main").textContent, /宽、高、毛重按商品自身规格估算/);
await change(length, "");
assert.deepEqual(cards(), before);
await clickText("‹ 返回精简浮窗");
await clickText("设置");
const preference = () =>
  [...root.querySelectorAll("label")]
    .find((l) => l.textContent.includes("缺包装时自动"))
    ?.querySelector("input");
assert.equal(preference().checked, true);
preference().click();
await wait(60);
await clickText("返回测算");
assert(cards().every((v) => v === "—"));
await close();
await reopen();
assert(cards().every((v) => v === "—"));
await clickText("设置");
assert.equal(preference().checked, false);
preference().click();
await wait(60);
await clickText("返回测算");
assert.deepEqual(cards(), before);
assert.equal(data["config:US"].routes[0].perKg, 20);
assert.equal(data["config:US"].routes[1].perKg, 80);
assert.equal(data["item:US:B08XVVJ992"].kg, undefined);
assert.equal(data["item:US:B08XVVJ992"].l, undefined);
await close();
console.log(
  "Auto-estimation OK: legacy configuration, instant estimates, edits, opt-out and reopen.",
);
// A conflicting package cannot turn into a partial or product-only quote.
const originalDetail = w.document.querySelector("#detailBullets_feature_div").innerHTML;
w.document.querySelector("#detailBullets_feature_div").innerHTML =
  "<ul><li>Package Dimensions : 5.04 x 4.61 x 2.24 inches; 4.16 ounces</li>" +
  "<li>Package Weight : 2 lb</li><li>Item Weight : 100 g</li></ul>";
await reopen();
assert.match(find("main").textContent, /包装信息冲突/);
assert.deepEqual(cards(), ["—", "—", "—"]);
await change(grams(), 120);
assert.equal(cards().length, 3);
assert(!cards().includes("—"));
await change(grams(), "");
assert.deepEqual(cards(), ["—", "—", "—"]);
await close();
w.document.querySelector("#detailBullets_feature_div").innerHTML = originalDetail;
// Without .local-rates.json, built-in US defaults (25/79) still calculate caps immediately.
delete data["config:US"];
const send = w.chrome.runtime.sendMessage;
w.chrome.runtime.sendMessage = async (m) => (m.kind === "rates" ? {} : send(m));
w.document.querySelector("li").textContent =
  "Package Dimensions : 11.34 x 10.12 x 3.54 inches; 1.48 pounds";
w.document.querySelector("#wayfinding-breadcrumbs_feature_div").textContent =
  "Clothing, Shoes & Jewelry › Women › Clothing › Active › Leggings";
w.document.querySelector("#price_inside_buybox").textContent = "$28.99";
w.eval(readFileSync("dist/floating.js", "utf8"));
await wait(240);
assert.match(badge(), /7.62.*服装 · 常规/);
assert.deepEqual(cards(), ["¥16.41", "−¥33.79", "−¥24.08"]);
find(".dispatchToggle").click();
await wait(30);
assert.match(
  find(".dispatch table tbody").textContent,
  /9.99.*6.77.*10.00.*7.62/,
);
find(".dateOverride button").click();
await wait(40);
assert.equal(data["item:US:B08XVVJ992"]?.date, undefined);
assert(!find(".dateOverride"));
assert.match(find(".dispatchBody").textContent, /美西销售日 .*自动/);
// Click unavailable swatch should not pause/lock calculation; clicking a real swatch pauses until refreshed.
w.document.body.insertAdjacentHTML(
  "beforeend",
  "<div id=twister><li class=swatchUnavailable data-asin=B000OUTSTK></li><li class=swatchSelect data-asin=B000000009></li></div>",
);
w.document.querySelector("#twister .swatchUnavailable").click();
await wait(60);
assert(find(".cards,.trio"));
// Invalid zero price must not leak internal 'approx' key in unsaved error message.
await change(find(".quickrow input"), 0);
assert.match(find("main").textContent, /未保存.*售价/);
assert.doesNotMatch(find("main").textContent, /approx/);
await change(find(".quickrow input"), "");
w.document.querySelector("#twister .swatchSelect").click();
await wait(60);
assert.match(find("main").textContent, /暂停测算/);
assert(!find(".cards,.trio"));
await wait(740);
assert(!find(".cards,.trio"));
w.document.querySelector("#ASIN").value = "B000000009";
w.document.querySelector("#price_inside_buybox").textContent = "$28.99";
w.document.querySelector("#detailBullets_feature_div li").textContent =
  "Package Dimensions : 9 x 6 x 1 inches; 1 lb 8 oz";
await wait(1440);
assert.match(find(".miniProduct").textContent, /B000000009/);
assert.equal(grams().placeholder, "680.389");
assert.equal(find(".quickrow input").value, "28.99");
await change(grams(), 100);
assert.equal(data["item:US:B000000009"].kg, 0.1);
assert.equal(data["item:US:B08XVVJ992"]?.kg, undefined);
// Brief conflict pause and settle on same ASIN preserves expanded Worksheet state.
await clickText("包装、费用与明细 ›");
assert(find(".grid.four input"));
w.document
  .querySelector("#twister")
  .insertAdjacentHTML(
    "beforeend",
    "<li id=tmpConflict class=swatchSelect data-asin=B000000099></li>",
  );
await wait(760);
assert(!find(".cards,.trio"));
w.document.querySelector("#tmpConflict").remove();
await wait(1440);
assert(find(".grid.four input"));
// Switching to another child with stale DOM specs triggers same-origin HTML refetch and immediately recalculates.
w.fetch = async (url) => ({
  ok: true,
  url: String(url),
  text: async () =>
    `<html><body><form id="addToCart"><input type="hidden" name="ASIN" value="B000000010"></form><span id="price_inside_buybox">$24.99</span><div id="detailBullets_feature_div"><li>Package Dimensions : 10 x 8 x 2 inches; 12 ounces</li></div></body></html>`,
});
w.document.querySelector("#twister .swatchSelect").setAttribute("data-asin", "B000000010");
w.document.querySelector("#ASIN").value = "B000000010";
w.history.replaceState({}, "", "/dp/B000000010?th=1&psc=1");
await wait(1600);
assert.match(find(".miniProduct").textContent, /B000000010/);
assert.equal(grams().placeholder, "340.194");
assert.equal(find(".quickrow input").value, "24.99");
assert.doesNotMatch(find("main").textContent, /变体切换后部分字段未刷新/);
find("[title=关闭浮窗]").click();
await wait(35);
w.close();
console.log(
  "Production floating bundle OK: auto category, freight, placement, live edits, reset, minimize and close.",
);

// Unsupported EU site (Amazon.fr) stays preview-only.
const { window: fr } = new JSDOM(
  `<input id=ASIN value="B008YETL18"><h1 id=productTitle>EcoDecalk FR</h1>
<div id=corePrice_feature_div><span class="a-price apex-pricetopay-value"><span class=a-offscreen>12,99 €</span></span></div>
<table id=prodDetails><tr><th>Item Weight</th><td>500 g</td></tr></table>`,
  {
    url: "https://www.amazon.fr/dp/B008YETL18",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const frAttach = fr.Element.prototype.attachShadow;
fr.Element.prototype.attachShadow = function (...args) {
  return (root = frAttach.apply(this, args));
};
const frMessages = [];
fr.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      frMessages.push(m.kind);
      return {};
    },
  },
  storage: { local: { get: async () => ({}), set: async () => {} } },
};
connect(fr);
fr.eval(readFileSync("dist/floating.js", "utf8"));
await wait(250);
assert.match(find(".overseas").textContent, /站点币种 EUR.*12,99 €.*仅预览/s);
assert(!find(".cards,.fx,.dispatchToggle,.trio"));
assert(!frMessages.includes("fx"));
find("[title=关闭浮窗]").click();
await wait(30);
fr.close();

// Amazon.de in an English storefront displaying USD must NOT parse USD as EUR.
const { window: deUsd } = new JSDOM(
  `<input id=ASIN value="B008YETL18"><h1 id=productTitle>EcoDecalk</h1>
<div id=corePrice_feature_div>
<span class="a-price apex-pricetopay-value"><span class=a-offscreen>USD8.59</span></span>
<span class="a-price apex-priceperunit-value"><span class=a-offscreen>USD17.18</span></span></div>
<table id=prodDetails><tr><th>Item Weight</th><td>500 g</td></tr></table>`,
  {
    url: "https://www.amazon.de/dp/B008YETL18",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const deUsdAttach = deUsd.Element.prototype.attachShadow;
deUsd.Element.prototype.attachShadow = function (...args) {
  return (root = deUsdAttach.apply(this, args));
};
const deUsdFxReq = [];
deUsd.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      if (m.kind === "fx") {
        deUsdFxReq.push(m.currency);
        return {
          base: "EUR",
          quote: "CNY",
          date: "2026-11-10",
          rate: 7.8,
          updated: Date.now(),
        };
      }
      return null;
    },
  },
  storage: { local: { get: async () => ({}), set: async () => {} } },
};
connect(deUsd);
deUsd.eval(readFileSync("dist/floating.js", "utf8"));
await wait(250);
assert.equal(find(".quickrow input").value, "");
assert.match(find("main").textContent, /USD 8\.59.*币种（EUR）不一致/s);
assert(!find('[aria-label*="入库配置"]'));
assert.deepEqual(deUsdFxReq, ["EUR"]);
find("[title=关闭浮窗]").click();
await wait(30);
deUsd.close();

// Amazon.de full calculation: EUR price, German dims/weight, 19% VAT, zero placement.
const { window: de } = new JSDOM(
  `<input id=ASIN value="B0DE123456"><h1 id=productTitle>Aufbewahrungsbox Set</h1>
<div id=wayfinding-breadcrumbs_feature_div><a>Küche, Haushalt &amp; Wohnen</a><a>Aufbewahren &amp; Ordnen</a></div>
<div id=corePrice_feature_div><span class="a-price apex-pricetopay-value"><span class=a-offscreen>19,99 €</span></span></div>
<div id=detailBullets_feature_div><li>Verpackungsabmessungen : 25,0 x 18,0 x 5,0 cm; 350 Gramm</li></div>`,
  {
    url: "https://www.amazon.de/dp/B0DE123456",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const deAttach = de.Element.prototype.attachShadow;
de.Element.prototype.attachShadow = function (...args) {
  return (root = deAttach.apply(this, args));
};
const deStore = {};
de.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      if (m.kind === "fx")
        return {
          base: "EUR",
          quote: "CNY",
          date: "2026-11-10",
          rate: 7.8,
          updated: Date.now(),
        };
      if (m.kind === "rates")
        return { DE: { ocean: 15, air: 55 } };
      if (m.kind === "change") return { ok: true };
      return null;
    },
  },
  storage: {
    local: {
      get: async (k) => {
        if (typeof k === "string") return { [k]: deStore[k] };
        const out = {};
        for (const key of k) if (key in deStore) out[key] = deStore[key];
        return out;
      },
      set: async (v) => Object.assign(deStore, v),
    },
  },
};
connect(de);
de.eval(readFileSync("dist/floating.js", "utf8"));
await wait(300);
assert.equal(find(".brand small").textContent, "DE");
assert.match(find(".fx").textContent, /^€1 ≈ ¥7\.8000/);
assert.equal(find(".quickrow input").value, "19.99");
assert.equal(find(".quickrow select").value, "家居用品");
assert.match(find(".dispatchToggle").textContent, /FBA €\d+\.\d{2}/);
assert.match(find(".fees").textContent, /VAT €3\.19/);
assert(!find('[aria-label*="入库配置"]'));
assert(find('[aria-label="VAT 税率 百分比"]'));
assert.match(find(".cards").textContent, /卡航 30%¥\d+\.\d{2}/);
assert.match(find(".trio").textContent, /卡航 ¥\/件¥15\/kg.*空运 ¥\/件¥55\/kg/);
find("[title=关闭浮窗]").click();
await wait(30);
de.close();

// Amazon.co.uk full calculation: GBP price, UK Parcel Dimensions, 20% VAT + 2% DSF, zero placement.
const { window: uk } = new JSDOM(
  `<input id=ASIN value="B0UK123456"><h1 id=productTitle>Heavy Duty Wrench</h1>
<div id=wayfinding-breadcrumbs_feature_div><a>DIY &amp; Tools</a><a>Hand Tools</a></div>
<div id=corePrice_feature_div><span class="a-price apex-pricetopay-value"><span class=a-offscreen>£24.99</span></span></div>
<table id=prodDetails><tr><th>Parcel Dimensions</th><td>28 x 20 x 8 cm; 450 g</td></tr></table>`,
  {
    url: "https://www.amazon.co.uk/dp/B0UK123456",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const ukAttach = uk.Element.prototype.attachShadow;
uk.Element.prototype.attachShadow = function (...args) {
  return (root = ukAttach.apply(this, args));
};
const ukStore = {};
uk.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      if (m.kind === "fx")
        return {
          base: "GBP",
          quote: "CNY",
          date: "2026-11-10",
          rate: 9.2,
          updated: Date.now(),
        };
      if (m.kind === "rates")
        return { UK: { ocean: 16, air: 58 } };
      if (m.kind === "change") return { ok: true };
      return null;
    },
  },
  storage: {
    local: {
      get: async (k) => {
        if (typeof k === "string") return { [k]: ukStore[k] };
        const out = {};
        for (const key of k) if (key in ukStore) out[key] = ukStore[key];
        return out;
      },
      set: async (v) => Object.assign(ukStore, v),
    },
  },
};
connect(uk);
uk.eval(readFileSync("dist/floating.js", "utf8"));
await wait(300);
assert.equal(find(".brand small").textContent, "UK");
assert.match(find(".fx").textContent, /^£1 ≈ ¥9\.2000/);
assert.equal(find(".quickrow input").value, "24.99");
assert.equal(find(".quickrow select").value, "工具家装");
assert.match(find(".dispatchToggle").textContent, /FBA £\d+\.\d{2}/);
assert.match(find(".fees").textContent, /VAT £4\.17.*DSF £0\.1[0-9]/);
assert(!find('[aria-label*="入库配置"]'));
assert.match(find(".cards").textContent, /卡航 30%¥\d+\.\d{2}/);
assert.match(find(".trio").textContent, /卡航 ¥\/件¥16\/kg.*空运 ¥\/件¥58\/kg/);
find("[title=关闭浮窗]").click();
await wait(30);
uk.close();

// Partial dimensions (UK 2D + weight): prefill known L/W, do not compute volumetric weight until H is filled,
// and show 恢复估算 only after customizing without collapsing dimensions on restore.
const { window: ukPartial } = new JSDOM(
  `<input id=ASIN value="B01J6RN7KW"><h1 id=productTitle>Silicone Spatula Set</h1>
<div id=wayfinding-breadcrumbs_feature_div><a>Home &amp; Kitchen</a><a>Cooking &amp; Dining</a><a>Spatulas</a></div>
<div id=corePrice_feature_div><span class="a-price apex-pricetopay-value"><span class=a-offscreen>£6.32</span></span></div>
<table id=prodDetails><tr><th>Item Dimensions L x W</th><td>26L x 2W centimetres</td></tr><tr><th>Item Weight</th><td>161 g</td></tr></table>`,
  {
    url: "https://www.amazon.co.uk/dp/B01J6RN7KW?th=1",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const ukPartialAttach = ukPartial.Element.prototype.attachShadow;
ukPartial.Element.prototype.attachShadow = function (...args) {
  return (root = ukPartialAttach.apply(this, args));
};
const ukPartialStore = {};
ukPartial.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      if (m.kind === "fx")
        return {
          base: "GBP",
          quote: "CNY",
          date: "2026-12-20",
          rate: 8.6,
          updated: Date.now(),
        };
      if (m.kind === "rates") return {};
      if (m.kind === "change") return { ok: true };
      return null;
    },
  },
  storage: {
    local: {
      get: async (k) => {
        if (typeof k === "string") return { [k]: ukPartialStore[k] };
        const out = {};
        for (const key of k) if (key in ukPartialStore) out[key] = ukPartialStore[key];
        return out;
      },
      set: async (v) => Object.assign(ukPartialStore, v),
    },
  },
};
connect(ukPartial);
ukPartial.eval(readFileSync("dist/floating.js", "utf8"));
await wait(300);
const [pL, pW, pH] = root.querySelectorAll(".packHelp input");
assert.equal(pL.value, "26");
assert.equal(pW.value, "2");
assert.equal(pH.value, "18.5");
assert.equal(find(".packHelp > .line button"), null);
assert.equal(root.querySelectorAll(".packHelp .fieldEstimated").length, 1);
assert.match(root.querySelector(".packHelp .fieldEstimated").textContent, /高 cm.*非真实估算/);
assert.match(find(".derivedAlert").textContent, /估算尺寸（非真实 · 按标准小号（小包裹））：高（18\.5 cm）.*\/6000/);
assert.match(find(".miniProduct").textContent, /26×2×18\.5 cm（估算 · 标准小号）/);
assert.match(find(".packHelp .weightMeta").textContent, /估算体积重 0\.160 kg（\/6000 · 非真实）.*毛重 0\.161 kg.*头程按毛重计费/);
assert.match(find(".packHelp .weightMeta").textContent, /FBA 体积重 0\.192 kg（\/5000 · 非真实）.*FBA按毛重/);
// Must NOT drop into Envelope (£1.76) by default — defaults to 标准小号 (低价小包裹 £2.75)
assert.match(find(".dispatchToggle").textContent, /FBA £2\.75.*低价小包裹.*毛重（估算 · 标准小号）/);
const ukTierBtns = [...root.querySelectorAll(".tierBar button")];
assert.equal(ukTierBtns.length, 3);
assert.equal(ukTierBtns[1].getAttribute("aria-pressed"), "true");
// Switch to 信封标准 -> recalculates as 标准信封 £1.76
ukTierBtns[0].click();
await wait(40);
assert.match(find(".dispatchToggle").textContent, /FBA £1\.76.*标准信封.*（估算 · 信封标准）/);
assert.equal(find(".packHelp > .line button")?.textContent, "恢复估算");
// Switch to 标准大号 -> recalculates as 标准包裹
ukTierBtns[2].click();
await wait(40);
assert.match(find(".dispatchToggle").textContent, /标准包裹.*（估算 · 标准大号）/);
// Restore estimate -> returns to default 标准小号 (低价小包裹 £2.75)
find(".packHelp > .line button").click();
await wait(40);
assert.equal(find(".packHelp > .line button"), null);
assert.match(find(".dispatchToggle").textContent, /FBA £2\.75.*低价小包裹.*（估算 · 标准小号）/);
const [, pRail, pAir] = root.querySelectorAll(".trio input");
assert.equal(pRail.placeholder, "¥3.86");
assert.equal(pAir.placeholder, "¥5.47");
// Manually fill height = 30 cm -> real volumetric weight (26*2*30/6000 = 0.260 kg) kicks in immediately.
await change(pH, 30);
assert.equal(find(".packHelp > .line button")?.textContent, "恢复估算");
assert.equal(root.querySelectorAll(".packHelp input").length, 3);
assert.equal(root.querySelectorAll(".packHelp .fieldEstimated").length, 0);
assert.equal(find(".derivedAlert"), null);
assert.match(find(".weightMeta").textContent, /体积重 0\.260 kg（\/6000）.*毛重 0\.161 kg.*头程按体积重计费/);
assert.equal(pRail.placeholder, "¥6.24");
assert.equal(pAir.placeholder, "¥8.84");
// Restore estimate -> clears manual H, keeps L/W/derived H open, reverts to derived non-real H and gross weight.
find(".packHelp > .line button").click();
await wait(40);
assert.equal(find(".packHelp > .line button"), null);
assert.equal(root.querySelectorAll(".packHelp input").length, 3);
assert.equal(pL.value, "26");
assert.equal(pW.value, "2");
assert.equal(pH.value, "18.5");
assert.equal(root.querySelectorAll(".packHelp .fieldEstimated").length, 1);
assert.match(find(".weightMeta").textContent, /估算体积重 0\.160 kg（\/6000 · 非真实）.*头程按毛重计费/);
assert.equal(pRail.placeholder, "¥3.86");
find("[title=关闭浮窗]").click();
await wait(30);
ukPartial.close();

// Weight-only (0 dims, 500 g, /6000): defaults to 标准小号 (15.8×15.8×12), switchable to 信封标准 / 标准大号.
const { window: deWeightOnly } = new JSDOM(
  `<input id=ASIN value="B0DE500001"><h1 id=productTitle>Weight Only Item</h1>
<div id=wayfinding-breadcrumbs_feature_div><a>Küche, Haushalt &amp; Wohnen</a><a>Aufbewahren &amp; Ordnen</a></div>
<div id=corePrice_feature_div><span class="a-price apex-pricetopay-value"><span class=a-offscreen>19,99 €</span></span></div>
<table id=prodDetails><tr><th>Item Weight</th><td>500 g</td></tr></table>`,
  {
    url: "https://www.amazon.de/dp/B0DE500001",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const deWAttach = deWeightOnly.Element.prototype.attachShadow;
deWeightOnly.Element.prototype.attachShadow = function (...args) {
  return (root = deWAttach.apply(this, args));
};
const deWStore = {};
deWeightOnly.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      if (m.kind === "fx")
        return { base: "EUR", quote: "CNY", date: "2026-12-20", rate: 7.8, updated: Date.now() };
      if (m.kind === "rates") return {};
      if (m.kind === "change") return { ok: true };
      return null;
    },
  },
  storage: {
    local: {
      get: async (k) => {
        if (typeof k === "string") return { [k]: deWStore[k] };
        const out = {};
        for (const key of k) if (key in deWStore) out[key] = deWStore[key];
        return out;
      },
      set: async (v) => Object.assign(deWStore, v),
    },
  },
};
connect(deWeightOnly);
deWeightOnly.eval(readFileSync("dist/floating.js", "utf8"));
await wait(300);
const [dL, dW, dH] = root.querySelectorAll(".packHelp input");
assert.equal(dL.value, "15.8");
assert.equal(dW.value, "15.8");
assert.equal(dH.value, "12");
assert.equal(root.querySelectorAll(".packHelp .fieldEstimated").length, 3);
assert.match(find(".derivedAlert").textContent, /按标准小号（小包裹）.*长、宽、高（15\.8×15\.8×12 cm）/);
assert.match(find(".dispatchToggle").textContent, /小包裹/);
const deTierBtns = [...root.querySelectorAll(".tierBar button")];
deTierBtns[2].click(); // 标准大号 -> 14.4×14.4×14.4
await wait(40);
assert.equal(dL.value, "14.4");
assert.equal(dW.value, "14.4");
assert.equal(dH.value, "14.4");
assert.match(find(".dispatchToggle").textContent, /标准包裹/);
deTierBtns[0].click(); // 信封标准 -> 22.4×22.3×6
await wait(40);
assert.equal(dL.value, "22.4");
assert.equal(dW.value, "22.3");
assert.equal(dH.value, "6");
assert.match(find(".dispatchToggle").textContent, /超大信封/);
deTierBtns[1].click(); // back to 标准小号
await wait(40);
await change(dL, 30);
assert.equal(dL.value, "30");
assert.equal(dW.value, "10.1");
assert.equal(dH.value, "9.9");
assert.equal(root.querySelectorAll(".packHelp .fieldEstimated").length, 2);
assert.equal(find(".packHelp > .line button")?.textContent, "恢复估算");
find("[title=关闭浮窗]").click();
await wait(30);
deWeightOnly.close();

// US thin 2D item (25×1.5×?, 200 g): must default to 标准大号 (大标), NOT 小标; user can switch to 标准小号 (小标).
const { window: usThin } = new JSDOM(
  `<input id=ASIN value="B0US200001"><h1 id=productTitle>US Thin 2D Item</h1>
<div id=wayfinding-breadcrumbs_feature_div><a>Home &amp; Kitchen</a><a>Kitchen &amp; Dining</a></div>
<div id=corePrice_feature_div><span class="a-price apex-pricetopay-value"><span class=a-offscreen>$19.99</span></span></div>
<table id=prodDetails><tr><th>Product Dimensions</th><td>25L x 1.5W cm</td></tr><tr><th>Item Weight</th><td>200 g</td></tr></table>`,
  {
    url: "https://www.amazon.com/dp/B0US200001",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  },
);
const usThinAttach = usThin.Element.prototype.attachShadow;
usThin.Element.prototype.attachShadow = function (...args) {
  return (root = usThinAttach.apply(this, args));
};
const usThinStore = {};
usThin.chrome = {
  runtime: {
    id: "test",
    sendMessage: async (m) => {
      if (m.kind === "fx")
        return { base: "USD", quote: "CNY", date: "2026-12-20", rate: 7.2, updated: Date.now() };
      if (m.kind === "rates") return {};
      if (m.kind === "change") return { ok: true };
      return null;
    },
  },
  storage: {
    local: {
      get: async (k) => {
        if (typeof k === "string") return { [k]: usThinStore[k] };
        const out = {};
        for (const key of k) if (key in usThinStore) out[key] = usThinStore[key];
        return out;
      },
      set: async (v) => Object.assign(usThinStore, v),
    },
  },
};
connect(usThin);
usThin.eval(readFileSync("dist/floating.js", "utf8"));
await wait(300);
const usTierBtns = [...root.querySelectorAll(".tierBar button")];
assert.equal(usTierBtns.length, 2);
assert.equal(usTierBtns[1].getAttribute("aria-pressed"), "true");
assert.match(find(".dispatchToggle").textContent, /大标.*（估算 · 标准大号）/);
usTierBtns[0].click(); // switch to 标准小号 (小标)
await wait(40);
assert.match(find(".dispatchToggle").textContent, /小标.*（估算 · 标准小号）/);
const [, , usH] = root.querySelectorAll(".packHelp input");
assert.equal(usH.value, "31.9");
find("[title=关闭浮窗]").click();
await wait(30);
usThin.close();

console.log(
  "FR preview + DE/UK floating bundle OK: currency mismatch guard, EUR/GBP fees, VAT, UK DSF, zero placement, partial dims & non-collapsing pack inputs.",
);
