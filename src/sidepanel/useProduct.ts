import { useEffect, useState } from "react";
import { extract, type Product } from "../extraction/amazon";

// During a twister update Amazon may keep old specs in the DOM. Suppress equal
// values for the remainder of this document, until the region actually changes.
export function guardVariant(next: Product, old: Product) {
  const value = {
    ...next,
    specs: { ...next.specs },
    source: { ...next.source },
    notes: [...next.notes],
  };
  let hidden = false;
  if (value.price === old.price && value.price !== undefined) {
    value.price = undefined;
    delete value.source.price;
    hidden = true;
  }
  if (value.displayPrice && value.displayPrice === old.displayPrice) {
    value.displayPrice = undefined;
    delete value.source.displayPrice;
    hidden = true;
  }
  for (const group of [
    ["l", "w", "h"],
    ["kg"],
    ["iteml", "itemw", "itemh"],
    ["itemKg"],
  ]) {
    if (
      group.some((k) => value.specs[k] !== undefined) &&
      group.every((k) => value.specs[k] === old.specs[k])
    ) {
      for (const k of group) {
        delete value.specs[k];
        delete value.source[k];
      }
      hidden = true;
    }
  }
  if (
    old.bsr?.length &&
    JSON.stringify(old.bsr) === JSON.stringify(value.bsr)
  ) {
    value.bsr = [];
    delete value.source.bsr;
  }
  if (value.image === old.image) {
    value.image = "";
    delete value.source.image;
  }
  if (value.variant === old.variant) {
    value.variant = "";
    delete value.source.variant;
  }
  if (value.fulfillment === old.fulfillment) {
    value.fulfillment = "";
    delete value.source.fulfillment;
  }
  if (value.title === old.title) {
    value.title = "";
    delete value.source.title;
  }

  if (hidden)
    value.notes.push(
      "变体切换后部分字段未刷新，已留空。可刷新商品页重新读取。",
    );
  return value;
}
export function useProduct(inPage = false) {
  const [product, set] = useState<Product | null>(null);
  useEffect(() => {
    let disposed = false,
      epoch = 0,
      busy = false,
      previous: Product | undefined,
      doc = "",
      prior: Product | undefined,
      tabId = -1;
    const reset = () => {
      epoch++;
      set(null);
    };
    const poll = async () => {
      if (disposed || busy) return;
      busy = true;
      const token = epoch;
      try {
        let next: Product | null | undefined;
        if (inPage) {
          if (!chrome.runtime?.id) return;
          next = extract(document);
        } else {
          const [tab] = await chrome.tabs.query({
            active: true,
            currentWindow: true,
          });
          if (
            !tab?.id ||
            !/^https:\/\/(?:www\.|smile\.)?amazon\.(?:com|co\.uk|de|it|es|fr)\//.test(
              tab.url || "",
            ) ||
            !/(?:^|\/)(?:dp|gp\/product|gp\/aw\/d|product)\/[a-z0-9]{10}(?:\/|$)/i.test(
              new URL(tab.url!).pathname,
            ) ||
            tab.status === "loading"
          )
            throw Error();
          tabId = tab.id;
          const [found] = await chrome.scripting.executeScript({
            target: { tabId },
            func: extract,
          });
          if (token !== epoch || disposed) return;
          next = found?.result;
          if (!next) throw Error();
          if (doc !== found.documentId) {
            prior = previous = undefined;
            doc = found.documentId;
          }
        }
        if (!next) throw Error();
        if (previous && previous.asin !== next.asin) prior = previous;
        const switching =
          previous &&
          previous.asin === next.asin &&
          previous.path !== next.path &&
          next.path !== next.asin;
        if (switching) {
          set(null);
          return;
        }
        previous = next;
        const value = prior ? guardVariant(next, prior) : next;
        set((old) =>
          JSON.stringify(value) === JSON.stringify(old) ? old : value,
        );
      } catch {
        if (!disposed && token === epoch) set(null);
      } finally {
        busy = false;
      }
    };
    const active = () => {
      reset();
      void poll();
    };
    const changed = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id === tabId && (info.url || info.status === "loading")) active();
    };
    if (!inPage) chrome.tabs.onActivated.addListener(active);
    if (!inPage) chrome.tabs.onUpdated.addListener(changed);
    void poll();
    const timer = setInterval(poll, inPage ? 700 : 1200);
    return () => {
      disposed = true;
      clearInterval(timer);
      if (!inPage) chrome.tabs.onActivated.removeListener(active);
      if (!inPage) chrome.tabs.onUpdated.removeListener(changed);
    };
  }, []);
  return product;
}
