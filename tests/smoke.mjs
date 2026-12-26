import { connect } from "./mockStorage.mjs";
import { readFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { setTimeout as wait } from "node:timers/promises";
const read = (path) => readFileSync("dist/" + path, "utf8");
const mf = JSON.parse(read("manifest.json"));
assert.equal(mf.manifest_version, 3);
assert.deepEqual([...mf.permissions].sort(), [
  "activeTab",
  "scripting",
  "sidePanel",
  "storage",
]);
assert.deepEqual(mf.host_permissions, ["https://api.frankfurter.dev/*"]);
const html = read(mf.side_panel.default_path);
assert(existsSync("dist/" + mf.background.service_worker));
assert(html.includes("/panel.js"));
const { window: w } = new JSDOM(html, {
  url: "https://panel.example/",
  runScripts: "outside-only",
});
const doc = w.document;
const data = {};
let activated,
  requested,
  docId = "1";
let id = "B000000001";
const listing = new JSDOM(
  '<input id="ASIN"><h1 id="productTitle">TEST</h1><span id="price_inside_buybox">$20.00</span>',
  { url: "https://www.amazon.com/dp/" + id, runScripts: "outside-only" },
);
listing.window.document.body.insertAdjacentHTML(
  "beforeend",
  '<script type="application/ld+json">' +
    JSON.stringify({
      "@type": "Product",
      sku: id,
      offers: {
        "@type": "Offer",
        price: 21,
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
      },
    }) +
    "</script>",
);
const activate = {
  addListener: (fn) => (activated = fn),
  removeListener: () => {},
};
w.chrome = {
  tabs: {
    query: async () => [{ id: 10, url: listing.window.document.URL }],
    onActivated: activate,
    onUpdated: { addListener: () => {} },
  },
  storage: {
    local: {
      get: async () => data,
      set: async (values) => Object.assign(data, values),
      remove: async (k) => delete data[k],
    },
  },
  scripting: {
    executeScript: async ({ func }) => {
      requested = true;
      listing.window.document.querySelector("input").value = id;
      const result = listing.window.eval("(" + func.toString() + ")()");
      return [{ documentId: docId, result }];
    },
  },
};
connect(w);
w.fetch = async () => ({
  ok: true,
  json: async () => ({
    base: "USD",
    quote: "CNY",
    date: new Date().toISOString().slice(0, 10),
    rate: 5,
  }),
});
w.scrollTo = () => {};
w.AbortSignal = AbortSignal;
const { build } = await import("esbuild");
w.eval(
  (
    await build({
      entryPoints: ["dist/panel.js"],
      bundle: true,
      format: "iife",
      write: false,
    })
  ).outputFiles[0].text,
);
await wait(200);
assert(requested);
const click = (text) => {
  const el = [...doc.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  );
  assert(el, text);
  el.click();
};
const input = async (label, v) => {
  const el = [...doc.querySelectorAll("label")]
    .find((n) => n.textContent.startsWith(label))
    ?.querySelector("input,select");
  assert(el, label);
  const prop = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(el),
    "value",
  );
  prop.set.call(el, String(v));
  el.dispatchEvent(
    new w.Event(el.tagName === "SELECT" ? "change" : "input", {
      bubbles: true,
    }),
  );
  await wait(30);
};
assert(doc.body.textContent.includes(id), doc.body.textContent.slice(0, 120));
const sendMessage = w.chrome.runtime.sendMessage;
let rejectBuy = true;
w.chrome.runtime.sendMessage = async (m) =>
  rejectBuy && m.change?.after?.buy !== m.change?.before?.buy
    ? { ok: false }
    : sendMessage(m);
await input("实际采购", 10);
await input("毛重 kg", 0.32);
assert.match(doc.body.textContent, /未保存.*采购/);
assert.equal(data["item:US:" + id].kg, 0.32);
assert.equal(data["item:US:" + id].buy, undefined);
rejectBuy = false;
click("重试保存");
await wait(50);
assert.equal(data["item:US:" + id].buy, 10);
assert.equal(data["item:US:" + id].kg, 0.32);
w.chrome.runtime.sendMessage = sendMessage;
await input("入库配置 $", 0);
await input("覆盖佣金", 3);
await input("配送含燃油", 5);
await input("全期仓储", 0);
click("设置");
await wait(40);
await input("计费方式", "fixed");
await input("¥ / 件", 8);
// Invalid intermediate edit must not lose subsequent valid edits when fixed.
const firstTarget = [...doc.querySelectorAll("label")]
  .find((n) => n.textContent.startsWith("目标利润率"))
  .querySelector("input");
const firstName = [...doc.querySelectorAll("label")]
  .find((n) => n.textContent.startsWith("名称"))
  .querySelector("input");
const origName = firstName.value;
const origTarget = firstTarget.value;
await input("目标利润率", 100);
assert.match(doc.body.textContent, /尚未保存/);
await input("名称", "美森快船测试");
await input("目标利润率", origTarget);
assert.equal(data["config:US"].routes[0].name, "美森快船测试");
await input("名称", origName);
assert.equal(data["config:US"].routes[0].name, origName);
const modes = [...doc.querySelectorAll("label")].filter((n) =>
  n.textContent.startsWith("计费方式"),
);
const air = modes[1].querySelector("select");
air.value = "fixed";
air.dispatchEvent(new w.Event("change", { bubbles: true }));
await wait(40);
const fixed = [...doc.querySelectorAll("label")]
  .filter((n) => n.textContent.startsWith("¥ / 件"))[1]
  .querySelector("input");
Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, "value").set.call(
  fixed,
  "30",
);
fixed.dispatchEvent(new w.Event("input", { bubbles: true }));
await wait(40);
const savedParcels = JSON.stringify(data["parcels:US:" + id]);
const upload = doc.querySelector("input[type=file]");
const payload = JSON.stringify({
  version: 1,
  market: "US",
  settings: data["config:US"],
});
Object.defineProperty(upload, "files", {
  value: [{ size: payload.length, text: async () => payload }],
});
upload.dispatchEvent(new w.Event("change", { bubbles: true }));
await wait(60);
assert.match(doc.body.textContent, /已导入并保存/);
const ratesUpload = doc.querySelectorAll("input[type=file]")[1];
const ratesJSON = readFileSync("src/rates/US/2026-27.json", "utf8");
Object.defineProperty(ratesUpload, "files", {
  value: [{ size: ratesJSON.length, text: async () => ratesJSON }],
});
w.chrome.runtime.sendMessage = async () => ({ ok: false });
ratesUpload.dispatchEvent(new w.Event("change", { bubbles: true }));
await wait(60);
assert.doesNotMatch(doc.body.textContent, /已导入并保存/);
assert.match(doc.body.textContent, /保存失败/);
w.chrome.runtime.sendMessage = sendMessage;
assert.equal(JSON.stringify(data["parcels:US:" + id]), savedParcels);
click("返回测算");
await wait(40);
assert.deepEqual(
  [...doc.querySelectorAll(".cards b")].map((x) => x.textContent),
  ["¥22.00", "¥5.00", "¥10.00"],
);
assert(doc.body.textContent.includes("42.00%"));
assert.equal(data["item:US:" + id].buy, 10);
assert.equal(data["item:US:" + id].kg, 0.32);
let copied;
Object.defineProperty(w.navigator, "clipboard", {
  value: {
    writeText: async (text) => {
      copied = text;
    },
  },
});
await input("促销减价", 2);
click("复制完整结果");
assert.match(copied, /折扣 \$2\.00 折后价 \$18\.00/);
assert.match(copied, /结构化价格不一致/);
await input("促销减价", 0);
const mass = () =>
  [...doc.querySelectorAll("label")]
    .find((el) => el.textContent.startsWith("毛重 kg"))
    .querySelector("input").value;
// Page has changed but the next scheduled extraction has not yet run.
id = "B000000002";
await input("实际采购", 999);
assert.equal(data["item:US:B000000001"].buy, 10);
assert.equal(data["item:US:B000000002"], undefined);
activated();
await wait(100);
assert.match(doc.body.textContent, /正在核对变体/);
for (let i = 0; i < 30 && !doc.body.textContent.includes(id); i++)
  await wait(50);
assert(doc.body.textContent.includes(id), doc.body.textContent.slice(0, 200));
assert.equal(mass(), "");
assert(!doc.body.textContent.includes("42.00%"));
assert(!doc.body.textContent.includes("¥22.00"));
id = "B000000001";
docId = "2";
activated();
await wait(100);
assert.equal(doc.querySelectorAll(".cards b")[0].textContent, "¥22.00");
assert.equal(mass(), "0.32");
// Site routes can be managed without saving any product in manual mode.
w.chrome.tabs.query = async () => [];
activated();
await wait(120);
click("设置");
await wait(50);
const count = data["config:US"].routes.length;
click("＋ 海运");
await wait(80);
assert.equal(data["config:US"].routes.length, count + 1);
assert(!("parcels:US:" in data));
w.close();
listing.window.close();
console.log(
  "Production bundle OK: manifest, serialized extraction, live inputs, reverse, forward, variant isolation, restore.",
);
