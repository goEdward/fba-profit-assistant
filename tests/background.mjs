import { JSDOM } from "jsdom";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
const { window: w } = new JSDOM('<h1 id="productTitle">US</h1>', {
  url: "https://www.amazon.com/dp/B08XVVJ992?th=1",
  runScripts: "outside-only",
  pretendToBeVisual: true,
});
let active = {},
  saved = {},
  panel = 0,
  count = 0;
const event = () => ({
  addListener(cb) {
    this.fire = cb;
  },
});
const click = event(),
  update = event(),
  removed = event(),
  message = event();
const tab = { id: 4, windowId: 3, url: w.document.URL };
const id = "test";
const area = (obj) => ({
  get: async () => obj,
  set: async (o) => Object.assign(obj, o),
  remove: async (k) => delete obj[k],
});
w.chrome = {
  action: { onClicked: click },
  tabs: { onUpdated: update, onRemoved: removed },
  runtime: {
    id,
    onMessage: message,
    sendMessage: (m) =>
      new Promise((done) => {
        if (message.fire(m, { id, tab }, done) !== true) done();
      }),
    getURL: (name) => "chrome-extension://test/" + name,
  },
  storage: {
    onChanged: { addListener() {}, removeListener() {} },
    session: area(active),
    local: area(saved),
  },
  sidePanel: { open: async () => panel++ },
  scripting: {
    executeScript: async ({ func, args, files, target }) => {
      assert.equal(target.tabId, 4);
      if (func) return [{ result: func(...args) }];
      assert.deepEqual(Array.from(files), ["floating.js"]);
      w.eval(readFileSync("dist/floating.js", "utf8"));
      count++;
      return [{}];
    },
  },
};
w.AbortSignal = AbortSignal;
w.fetch = async (url) => ({
  ok: true,
  json: async () =>
    url.endsWith("local-rates.json")
      ? { ocean: 20, air: 80 }
      : url.includes("/EUR/")
        ? {
            base: "EUR",
            quote: "CNY",
            rate: 7.8,
            date: new Date().toISOString().slice(0, 10),
          }
        : url.includes("/GBP/")
          ? {
              base: "GBP",
              quote: "CNY",
              rate: 9.2,
              date: new Date().toISOString().slice(0, 10),
            }
          : {
              base: "USD",
              quote: "CNY",
              rate: 7,
              date: new Date().toISOString().slice(0, 10),
            },
});
const worker = await build({
  entryPoints: ["dist/background.js"],
  bundle: true,
  format: "iife",
  write: false,
});
w.eval(worker.outputFiles[0].text);
const host = () => w.document.querySelector("[data-fpa-instance]");
update.fire(4, { status: "complete" }, tab);
await wait(10);
assert.equal(count, 0);
click.fire(tab);
await wait(170);
assert(host());
assert.equal(saved["config:US"].routes[0].perKg, 20);
assert.equal(saved.fx.rate, 7);
assert.equal(active["float:4"], true);
update.fire(4, { status: "complete" }, tab);
await wait(20);
assert.equal(count, 1);
click.fire(tab);
await wait(25);
assert(!host());
assert.equal(active["float:4"], undefined);
click.fire({ ...tab, url: "https://example.org/dp/B08XVVJ992" });
assert.equal(panel, 1);
assert.equal(count, 1);
click.fire(tab);
click.fire(tab);
await wait(160);
assert(!host());
assert.equal(count, 2);
assert.equal(active["float:4"], undefined);
const eurFx = await w.chrome.runtime.sendMessage({
  kind: "fx",
  force: true,
  currency: "EUR",
});
const gbpFx = await w.chrome.runtime.sendMessage({
  kind: "fx",
  force: true,
  currency: "GBP",
});
assert.equal(eurFx.rate, 7.8);
assert.equal(gbpFx.rate, 9.2);
assert.equal(saved["fx:EUR"].rate, 7.8);
assert.equal(saved["fx:GBP"].rate, 9.2);
assert.equal(saved.fx.rate, 7);
w.close();
console.log(
  "Worker OK: active tab gating, toggle, no duplicate, FX and rates messaging, fallback.",
);
