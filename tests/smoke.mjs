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
await input("实际采购", 10);
await input("毛重 kg", 0.32);
await input("入库配置 $", 0);
await input("覆盖佣金", 3);
await input("配送含燃油", 5);
await input("全期仓储", 0);
click("设置");
await wait(40);
await input("计费方式", "fixed");
await input("¥ / 件", 8);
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
await wait(450);
assert(doc.body.textContent.includes(id));
assert.equal(mass(), "");
assert(!doc.body.textContent.includes("42.00%"));
assert(!doc.body.textContent.includes("¥22.00"));
id = "B000000001";
docId = "2";
activated();
await wait(100);
assert.equal(doc.querySelectorAll(".cards b")[0].textContent, "¥22.00");
assert.equal(mass(), "0.32");
w.close();
listing.window.close();
console.log(
  "Production bundle OK: manifest, serialized extraction, live inputs, reverse, forward, variant isolation, restore.",
);
