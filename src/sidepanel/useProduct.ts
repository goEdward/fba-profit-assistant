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
  const stale = (key: string) =>
    !next.stamps[key] || next.stamps[key] === old.stamps[key];
  if (
    stale("price") &&
    value.source.price !== "JSON-LD · 在售" &&
    value.price === old.price &&
    value.price !== undefined
  ) {
    value.price = undefined;
    delete value.source.price;
    hidden = true;
  }
  if (
    stale("displayPrice") &&
    value.displayPrice &&
    value.displayPrice === old.displayPrice
  ) {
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
      group.every((k) => stale(k) && value.specs[k] === old.specs[k])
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

  if (hidden && !value.notes.some((note) => note.startsWith("变体切换")))
    value.notes.push(
      "变体切换后部分字段未刷新，已留空。可刷新商品页重新读取。",
    );
  return value;
}
function signature(p: Product) {
  return JSON.stringify([
    p.market,
    p.asin,
    p.path,
    p.variant,
    p.price,
    p.displayPrice,
    p.specs,
  ]);
}

// Compare a pending frame with the last confirmed product, never with
// another pending frame. Keep raw values for detecting stale DOM regions.
export function variantTracker(onUnconfirmed?: (p: Product) => void) {
  let last: Product | undefined, pending: Product | undefined;
  let stale: Product[] = [],
    interrupted: Product[] = [];
  const guarded = (p: Product) => stale.reduce(guardVariant, p);
  let candidate = "",
    since = 0;
  return (
    next: Product,
    now = Date.now(),
    acceptedFrame = "",
  ): Product | undefined => {
    if (
      next.conflict ||
      (last && last.source.asin !== "地址" && next.source.asin === "地址")
    ) {
      candidate = "";
      return;
    }
    if (last && signature(last) !== signature(next)) {
      const changed = last.asin !== next.asin;
      const pathAhead =
        !changed && next.path !== last.path && next.path !== next.asin;
      const shown = guarded(last);
      const priceChanged =
        (shown.price !== undefined && shown.price !== next.price) ||
        (shown.displayPrice !== undefined &&
          shown.displayPrice !== next.displayPrice);
      const specsChanged = Object.keys(shown.specs).some(
        (k) => shown.specs[k] !== next.specs[k],
      );
      const labelChanged = !!shown.variant && shown.variant !== next.variant;
      // Missing fields arriving after the identity changed complete that
      // switch. Do not treat them as fresh evidence of another switch.
      const dataAhead =
        !changed &&
        (priceChanged ||
          labelChanged ||
          (specsChanged && (next.hasTwister || next.specs.kg !== undefined)));
      if (pathAhead || dataAhead || changed) {
        const frame = signature(next);
        if (changed && pending && pending.asin !== next.asin) {
          // A → B → C can leave B's offer under C even if B never settled.
          interrupted = [pending, ...interrupted].slice(0, 2);
        }
        if (changed) pending = next;
        if (candidate !== frame) {
          candidate = frame;
          since = now;
          return;
        }
        if (now - since < (changed ? 250 : 1400)) return;
        if (pathAhead && next.source.asin !== "购买框 ASIN") return;
        // A delayed ASIN can lag by many seconds. A timeout alone cannot
        // associate a changed offer with the old selected variation.
        if (dataAhead && (labelChanged || (priceChanged && specsChanged)))
          return;
        if (
          dataAhead &&
          priceChanged &&
          next.hasTwister &&
          next.source.price !== "JSON-LD · 在售"
        ) {
          if (
            pending ||
            next.path !== last.path ||
            next.variant !== last.variant
          )
            return;
          if (!next.confirmedSelection && acceptedFrame !== frame) {
            if (next.source.asin !== "地址" && next.price !== undefined)
              onUnconfirmed?.(next);
            return;
          }
        }
      }
      if (changed)
        stale = [last, ...interrupted.filter((p) => p.asin !== next.asin)];
    }
    interrupted = [];
    candidate = "";
    pending = undefined;
    last = next;
    return guarded(next);
  };
}
export type Listing = Product & { verify: () => Promise<boolean> };
export function useProduct(inPage = false) {
  const [product, set] = useState<Listing | null | undefined>(undefined);
  const [confirmation, offer] = useState<{
    asin: string;
    price: number;
    accept: () => void;
  }>();
  useEffect(() => {
    let uncertain: Product | undefined;
    let disposed = false,
      epoch = 0,
      busy = false,
      track = variantTracker((p) => {
        uncertain = p;
      }),
      retry: ReturnType<typeof setTimeout> | undefined,
      doc = "",
      tabId = -1,
      expected = "";
    const reset = () => {
      epoch++;
      offer(undefined);
      set(undefined);
    };
    const poll = async (acceptedFrame = "") => {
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
            track = variantTracker((p) => {
              uncertain = p;
            });
            doc = found.documentId;
          }
        }
        if (!next) throw Error();
        if (expected && next.asin !== expected) {
          set(undefined);
          return;
        }
        if (!next.conflict) expected = "";
        uncertain = undefined;
        const value = track(next, Date.now(), acceptedFrame);
        const frame = signature(next),
          sourceTab = tabId,
          sourceDoc = doc;
        // A manual confirmation is good for this frame, tab and document only.
        offer(
          uncertain
            ? {
                asin: next.asin,
                price: next.price!,
                accept: () => {
                  if (
                    !disposed &&
                    epoch === token &&
                    sourceTab === tabId &&
                    sourceDoc === doc
                  )
                    void poll(frame);
                },
              }
            : undefined,
        );
        // A user can edit between polls. Verify the raw snapshot at the
        // point of saving, including the document for side-panel edits.
        const verify = async () => {
          if (token !== epoch || expected) return false;
          let fresh: Product | null | undefined;
          if (inPage) fresh = extract(document);
          else {
            const [tab] = await chrome.tabs.query({
              active: true,
              currentWindow: true,
            });
            if (tab?.id !== sourceTab || tab.status === "loading") return false;
            const [found] = await chrome.scripting.executeScript({
              target: { tabId: sourceTab },
              func: extract,
            });
            if (found?.documentId !== sourceDoc) return false;
            fresh = found.result;
          }
          const valid =
            token === epoch &&
            !!fresh &&
            !fresh.conflict &&
            signature(fresh) === frame;
          if (!valid && token === epoch && !disposed) {
            reset();
            void poll();
          }
          return valid;
        };
        if (value || next.conflict) {
          clearTimeout(retry);
          retry = undefined;
        } else if (retry === undefined) {
          retry = setTimeout(() => {
            retry = undefined;
            void poll();
          }, 360);
        }
        const listing = value ? { ...value, verify } : undefined;
        set((old) =>
          JSON.stringify(listing) === JSON.stringify(old) ? old : listing,
        );
      } catch {
        if (!disposed && token === epoch) {
          offer(undefined);
          set(null);
        }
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
    const selecting = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(
          '#twister,[id^="inline-twister"],[id^="variation_"]',
        )
      ) {
        const card = event.target.closest<HTMLElement>("[data-asin]");
        const id = card?.dataset.asin;
        expected = id && /^[a-z0-9]{10}$/i.test(id) ? id.toUpperCase() : "";
        reset();
        clearTimeout(retry);
        retry = setTimeout(() => {
          retry = undefined;
          void poll();
        }, 320);
      }
    };
    if (inPage) document.addEventListener("click", selecting, true);
    if (!inPage) chrome.tabs.onActivated.addListener(active);
    if (!inPage) chrome.tabs.onUpdated.addListener(changed);
    void poll();
    const timer = setInterval(poll, inPage ? 700 : 1200);
    return () => {
      disposed = true;
      clearInterval(timer);
      clearTimeout(retry);
      document.removeEventListener("click", selecting, true);
      if (!inPage) chrome.tabs.onActivated.removeListener(active);
      if (!inPage) chrome.tabs.onUpdated.removeListener(changed);
    };
  }, []);
  return { product, confirmation };
}
