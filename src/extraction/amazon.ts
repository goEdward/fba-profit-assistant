// Serialized by chrome.scripting. Keep all helpers inside the function.
export function extract(doc: Document = document, href?: string) {
  const url = new URL(href || doc.URL);
  const suffix = url.hostname.match(
    /^(?:www\.|smile\.)?amazon\.(com|co\.uk|de|it|es|fr)$/,
  )?.[1];
  const path = url.pathname
    .match(
      /\/(?:dp|gp\/product|gp\/aw\/d|product)\/([a-z0-9]{10})(?:\/|$)/i,
    )?.[1]
    .toUpperCase();
  if (!suffix || !path || url.protocol !== "https:") return null;
  const market =
    ({ com: "US", "co.uk": "UK" } as Record<string, string>)[suffix] ||
    suffix.toUpperCase();
  const currency = market === "US" ? "USD" : market === "UK" ? "GBP" : "EUR";
  const q = (s: string) => doc.querySelector(s);
  const clean = (s?: string | null) =>
    (s || "")
      .replace(/[\u200e\u200f\u202a-\u202e]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const txt = (s: string) => {
    const el = q(s);
    if (!el) return "";
    if (!el.querySelector("style,script")) return clean(el.textContent);
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll("style,script").forEach((node) => node.remove());
    return clean(copy.textContent);
  };
  const id = (s?: string | null) =>
    s && /^[A-Z0-9]{10}$/i.test(s) ? s.toUpperCase() : "";
  // Hidden ASIN inputs are normal. Check the purchase container instead.
  const collapsibleSpec =
    ".a-expander-content,.a-expander-section-content,.voyager-ns-desktop-expander-container,#voyager-ns-desktop-side-sheet-container";
  const hidden = (node: Element | null, allowExpander = false) => {
    const inSheet =
      allowExpander &&
      !!node?.closest("#voyager-ns-desktop-side-sheet-container");
    for (let el = node; el; el = el.parentElement) {
      if (allowExpander && el.matches(collapsibleSpec)) continue;
      if (el.matches("[hidden],.aok-hidden,.a-hidden")) return true;
      const css = doc.defaultView?.getComputedStyle(el);
      if (
        css &&
        (css.display === "none" ||
          (!inSheet && /^(hidden|collapse)$/.test(css.visibility)))
      )
        return true;
    }
    return false;
  };
  const boxes = new Set<string>(),
    swatches = new Set<string>();
  const groups = new Map<Element, Set<string>>();
  for (const el of doc.querySelectorAll<HTMLInputElement>(
    '#addToCart input[name="ASIN" i],#buybox input[name="ASIN" i],#buyNow input[name="ASIN" i],#desktop_buybox input[name="ASIN" i],#buybox_feature_div form[action*="add-to-cart"] input[name="ASIN" i],#qualifiedBuybox form[action*="add-to-cart"] input[name="ASIN" i]',
  )) {
    const value = id(el.value);
    if (value && !el.matches(":disabled") && !hidden(el.parentElement))
      boxes.add(value);
  }
  const twister = '#twister,[id^="inline-twister"],[id^="variation_"]';
  for (const el of doc.querySelectorAll(
    ":is(" +
      twister +
      ") :is([aria-checked=true],[aria-selected=true],.a-button-selected,.swatchSelect,option:checked)",
  )) {
    const card = el.closest("[data-asin],[data-defaultasin]");
    const value =
      id(card?.getAttribute("data-asin")) ||
      id(card?.getAttribute("data-defaultasin"));
    if (!value || hidden(card)) continue;
    swatches.add(value);
    const group =
      card!.closest('[id^="variation_"],[id^="inline-twister-row-"],#twister') ||
      card!;
    let set = groups.get(group);
    if (!set) {
      set = new Set<string>();
      groups.set(group, set);
    }
    set.add(value);
  }
  const box = [...boxes][0];
  const fallback = Array.from(
    doc.querySelectorAll<HTMLInputElement>("#ASIN"),
  ).find(
    (el) =>
      !el.matches(":disabled") && !hidden(el.parentElement) && id(el.value),
  );
  const current = box || id(fallback?.value);
  const selected =
    current && swatches.has(current) ? current : [...swatches][0];
  const sameGroupConflict = Array.from(groups.values()).some(
    (set) => set.size > 1,
  );
  const multiDimAligned = groups.size > 1 && current === path;
  const conflict =
    boxes.size > 1 ||
    sameGroupConflict ||
    (!!current &&
      swatches.size > 0 &&
      !swatches.has(current) &&
      !multiDimAligned) ||
    (!current && swatches.size > 1);
  const asin = current || selected || path;
  const source: Record<string, string> = {
    asin: box
      ? "购买框 ASIN"
      : current
        ? "页面 ASIN"
        : selected
          ? "已选变体"
          : "地址",
    market: "域名",
    currency: "站点币种",
  };
  let title = txt("#productTitle,#title_feature_div h1,h1[itemprop=name]");
  let image =
    q("#landingImage,#imgBlkFront,#main-image")?.getAttribute("src") || "";
  let category = txt(
    "#wayfinding-breadcrumbs_feature_div,#wayfinding-breadcrumbs_container",
  );
  const crumbs = Array.from(
    doc.querySelectorAll(
      "#wayfinding-breadcrumbs_feature_div a,#wayfinding-breadcrumbs_container a",
    ),
  )
    .map((a) => clean(a.textContent))
    .filter(Boolean);
  if (crumbs.length > 1) category = crumbs.join("›");
  const fields: Record<string, Element> = {};
  let price: number | undefined, structured: number | undefined;
  const notes: string[] = [];
  const amount = (s: string) => {
    const t = s.trim();
    if (market === "US") {
      if (!/^\$\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(t)) return;
      const v = Number(t.replace(/[$,\s]/g, ""));
      return v > 0 ? v : undefined;
    }
    if (market === "UK") {
      const m =
        t.match(/^(?:£|GBP)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/) ||
        t.match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:£|GBP)$/);
      if (!m) return;
      const v = Number(m[1].replace(/,/g, ""));
      return v > 0 ? v : undefined;
    }
    if (market === "DE") {
      const m =
        t.match(/^(?:€|EUR)\s*([\d.,]+)$/) ||
        t.match(/^([\d.,]+)\s*(?:€|EUR)$/);
      if (!m) return;
      const num = m[1];
      let v: number;
      if (/^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}$/.test(num)) {
        v = Number(num.replace(/\./g, "").replace(",", "."));
      } else if (/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(num)) {
        v = Number(num.replace(/,/g, ""));
      } else if (/^\d{1,3}(?:\.\d{3})+$/.test(num)) {
        v = Number(num.replace(/\./g, ""));
      } else {
        return;
      }
      return v > 0 && Number.isFinite(v) ? v : undefined;
    }
    return;
  };
  for (const tag of doc.querySelectorAll(
    'script[type="application/ld+json"]',
  )) {
    try {
      const data = JSON.parse(tag.textContent || "");
      for (const p of [data["@graph"] || data].flat()) {
        if (
          !category &&
          p?.["@type"] === "BreadcrumbList" &&
          Array.isArray(p.itemListElement)
        ) {
          const items = p.itemListElement.map(
            (v: { name?: string; item?: { name?: string } }) =>
              v?.name ?? v?.item?.name,
          );
          if (
            items.length > 1 &&
            items.every((s: unknown) => typeof s === "string" && s.length > 0)
          ) {
            category = items.join("›");
            source.category = "JSON-LD · 导航分类";
          }
        }
        if (p?.["@type"] !== "Product" || id(p.asin || p.sku) !== asin)
          continue;
        const offer = Array.isArray(p.offers)
          ? p.offers.length === 1
            ? p.offers[0]
            : null
          : p.offers;
        if (
          offer?.["@type"] === "Offer" &&
          offer.priceCurrency === currency &&
          /InStock$/.test(offer.availability) &&
          (market === "US" || market === "DE" || market === "UK")
        ) {
          const sym = currency === "USD" ? "$" : currency === "GBP" ? "£" : "€";
          structured = amount(sym + String(offer.price ?? "").trim());
        }
        if (typeof p.name === "string") {
          title = p.name;
          source.title = "JSON-LD";
        }
        if (typeof p.category === "string" && !category) {
          category = p.category;
          source.category = "JSON-LD";
        }
        const img = [p.image].flat()[0];
        if (!image && typeof img === "string") {
          image = img;
          source.image = "JSON-LD";
        }
      }
    } catch {}
  }
  const alt: Record<string, string> = {
    优惠券: "#couponText,#couponFeature,.couponBadge",
    订阅: "#sns-base-price .a-offscreen,#snsAccordionRowMiddle .a-price .a-offscreen,#sns-base-price",
    会员: "#primeExclusivePricing_feature_div,#priceblock_primeprice",
    划线: "#corePrice_feature_div .a-price[data-a-strike=true] .a-offscreen",
    运费: "#mir-layout-DELIVERY_BLOCK-slot-PRIMARY_DELIVERY_MESSAGE_LARGE [data-csa-c-delivery-price]",
  };
  for (const [name, s] of Object.entries(alt)) {
    const value =
      name === "运费"
        ? q(s)?.getAttribute("data-csa-c-delivery-price")
        : txt(s);
    if (value)
      notes.push(
        name +
          " · " +
          (name === "订阅"
            ? value.match(/(?:[$€£]\s*[0-9.,]+|[0-9.,]+\s*[€£])/)?.[0] ||
              "请核实"
            : value.slice(0, 75)),
      );
  }
  const exclusive = !!txt(
    "#primeExclusivePricing_feature_div,#priceblock_primeprice",
  );
  const block = txt("#availability");
  // Storefront prices can be displayed in a different currency from the site's.
  // Keep the visible quote separate so cross-currency storefronts never feed into
  // numeric calculations for another currency.
  let displayPrice: string | undefined;
  if (
    market !== "US" &&
    !exclusive &&
    !/unavailable|out of stock|nicht verfügbar|nicht auf lager/i.test(block)
  ) {
    const priceArea = txt(
      "#corePrice_feature_div,#corePriceDisplay_desktop_feature_div",
    );
    if (
      !/(?:[0-9€£$])\s*(?:[-–—]|to|bis)\s*(?:[0-9€£$]|USD|EUR|GBP)/i.test(
        priceArea,
      )
    ) {
      for (const selector of [
        "#price_inside_buybox",
        "#corePrice_feature_div .apex-pricetopay-value .a-offscreen",
        "#corePrice_feature_div .priceToPay .a-offscreen",
        "#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen",
        "#corePrice_feature_div .a-price .a-offscreen",
      ]) {
        const visible = Array.from(doc.querySelectorAll(selector)).filter(
          (el) =>
            !hidden(el) &&
            !el.closest(
              "del,s,.a-text-price,[data-a-strike=true],.aok-hidden,[hidden],[id*=sns],[id*=primeExclusive],[id*=coupon],.pricePerUnit,.apex-priceperunit-value",
            ),
        );
        const prices = visible
          .map((el) => clean(el.textContent))
          .filter((v) =>
            /^(?:(?:USD|EUR|GBP|€|£|\$)\s*\d[\d.,]*|\d[\d.,]*\s*(?:USD|EUR|GBP|€|£|\$))$/.test(
              v,
            ),
          );
        if (!prices.length) continue;
        if (new Set(prices).size === 1) {
          displayPrice = prices[0].replace(/^(USD|EUR|GBP)\s*/, "$1 ");
          source.displayPrice = selector;
          fields.displayPrice = visible.find(
            (el) => clean(el.textContent) === prices[0],
          )!;
        }
        break;
      }
    }
  }
  const priceText = txt(
    "#corePrice_feature_div,#corePriceDisplay_desktop_feature_div,#priceblock_ourprice,#price",
  );
  const range =
    /(?:[$€£]|USD|EUR|GBP)\s*[\d,.]+\s*(?:[-–—]|to|bis)\s*(?:[$€£]|USD|EUR|GBP)/.test(
      priceText,
    ) ||
    /\d[\d.,]*\s*[€£]\s*(?:[-–—]|to|bis)\s*\d[\d.,]*\s*[€£]/.test(priceText);
  if (
    range ||
    /currently unavailable|out of stock|derzeit nicht verfügbar|nicht auf lager/i.test(
      block,
    )
  )
    notes.push("区间或无库存，请确认售价");
  else if (market === "US" || market === "DE" || market === "UK") {
    for (const sel of [
      "#newBuyBoxPrice",
      "#price_inside_buybox",
      "#apex_offerDisplay_desktop .priceToPay .a-offscreen",
      "#corePrice_feature_div .apex-pricetopay-value .a-offscreen",
      "#corePrice_feature_div .priceToPay .a-offscreen",
      "#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen",
      "#corePriceDisplay_desktop_feature_div .a-price .a-offscreen",
      "#priceblock_ourprice",
      "#priceblock_dealprice",
      "#corePrice_feature_div .a-price .a-offscreen",
    ]) {
      const candidates = Array.from(doc.querySelectorAll(sel)).filter(
        (el) =>
          !hidden(el) &&
          !el.closest(
            "del,s,.a-text-price,[data-a-strike=true],.aok-hidden,[hidden],[id*=sns],[id*=primeExclusive],[id*=coupon],.pricePerUnit,.apex-priceperunit-value",
          ),
      );
      const values = [
        ...new Set(
          candidates.map((el) => amount(clean(el.textContent))).filter(Boolean),
        ),
      ];
      if (values.length > 1) {
        notes.push("多价冲突");
        structured = undefined;
        break;
      }
      if (values.length === 1) {
        price = values[0];
        source.price = sel;
        fields.price = candidates.find(
          (el) => amount(clean(el.textContent)) === price,
        )!;
        break;
      }
    }
    if (
      exclusive &&
      !source.price?.includes("buybox") &&
      !source.price?.includes("BuyBox")
    ) {
      price = undefined;
      notes.push("会员价待确认");
    } else if (structured && (!price || price === structured)) {
      price = structured;
      source.price = "JSON-LD · 在售";
    } else if (price && structured)
      notes.push("结构化价格不一致，采用购买区，请核对");
  }
  const specs: Record<string, number> = {};
  let ambiguousPackageWeight = false;
  let dimensionConflict = false, weightConflict = false;
  // Compare complete packages independently of the order of the sides.
  let packageSides: number[] | undefined;
  function comparePackage(sides: number[]) {
    if (!sides.every((n) => n > 0 && Number.isFinite(n))) return;
    sides.sort((a, b) => b - a);
    const prior = packageSides;
    if (!prior) packageSides = sides;
    else if (sides.some((n, i) =>
      Math.abs(n - prior[i]) > Math.max(0.05, Math.min(n, prior[i]) * 0.01)))
      dimensionConflict = true;
  }
  function weight(s: string, pkg: boolean) {
    const parse = (text: string) => {
      const m = text
        .trim()
        .match(
          /^(\d+(?:\.\d+)?)\s*(pounds?|lbs?|ounces?|oz|kilograms?|kg|grams?|g)\.?(?:\s*(?:,|\+)?\s*(\d+(?:\.\d+)?)\s*(ounces?|oz|grams?|g)\.?)?$/i,
        );
      if (!m) return;
      const u = m[2].toLowerCase()[0],
        extra = +(m[3] || 0);
      if (
        m[4] &&
        !(
          (/^[pl]/.test(u) && /^o/i.test(m[4]) && extra < 16) ||
          (u === "k" && /^g/i.test(m[4]) && extra < 1000)
        )
      )
        return;
      if (u === "k") return +m[1] + extra / 1000;
      if (u === "g") return +m[1] / 1000;
      return (u === "o" ? +m[1] / 16 : +m[1] + extra / 16) * 0.45359237;
    };
    const parts = s.match(/^([^()]+?)(?:\s*\(([^()]+)\))?$/);
    const value = parts && parse(parts[1]);
    const equivalent = parts?.[2] ? parse(parts[2]) : value;
    if (
      value &&
      equivalent &&
      Math.abs(value - equivalent) <= Math.max(0.0005, value * 0.01)
    )
      return value;
    if (pkg) ambiguousPackageWeight = true;
    if (!notes.includes("重量单位或换算不明确，请确认重量"))
      notes.push("重量单位或换算不明确，请确认重量");
  }
  function read(key: string, v: string, area: string, node: Element) {
    let k = clean(key)
      .replace(/\s*:\s*$/, "")
      .toLowerCase();
    if (market === "DE" || market === "UK") {
      if (
        /^(?:verpackungsabmessungen|verpackungsmaße|paketabmessungen|paketmaße|abmessungen des pakets|abmessungen der verpackung|parcel dimensions|boxed-product dimensions)(?:\s+(?:th|[ldwhbt])\s*[x×]\s*(?:th|[ldwhbt])(?:\s*[x×]\s*(?:th|[ldwhbt]))?)?$/.test(
          k,
        )
      )
        k = "package dimensions";
      if (
        /^(verpackungsgewicht|versandgewicht|paketgewicht|boxed-product weight)$/.test(
          k,
        )
      )
        k = "package weight";
      if (
        /^(?:produktabmessungen|produktmaße|artikelabmessungen|artikelmaße|abmessungen des artikels|abmessungen des produkts|abmessungen|größe und\/oder gewicht)(?:\s+(?:th|[ldwhbt])\s*[x×]\s*(?:th|[ldwhbt])(?:\s*[x×]\s*(?:th|[ldwhbt]))?)?$/.test(
          k,
        )
      )
        k = "product dimensions";
      if (/^(artikelgewicht|produktgewicht)$/.test(k)) k = "item weight";
      if (market === "DE") v = v.replace(/(\d),(?=\d)/g, "$1.");
      v = v
        .replace(/\b(?:kilogramm|kilogrammes?)\b/gi, "kg")
        .replace(/\b(?:gramm|grammes?)\b/gi, "g")
        .replace(/\b(?:zentimeter|centimetres?)\b/gi, "cm")
        .replace(/\b(?:millimeter|millimetres?)\b/gi, "mm")
        .replace(/\b(?:metern?|metres?)\b/gi, "m");
    }
    const dimSuffix =
      "(?: (?:th|[ldwhbt]) ?[x×] ?(?:th|[ldwhbt])(?: ?[x×] ?(?:th|[ldwhbt]))?)?";
    const pkg = new RegExp(
      `^(?:item )?(?:package|packaging|shipping) (?:dimensions${dimSuffix}|weight)$`,
    ).test(k);
    if (
      !pkg &&
      !new RegExp(
        `^(?:(?:product|item)(?: display)? (?:dimensions${dimSuffix}|weight)|(?:overall |assembled )?dimensions${dimSuffix})$`,
      ).test(k)
    )
      return;
    const put = (name: string, value?: number, replace = false) => {
      if (name === "kg" && value && specs.kg &&
          Math.abs(value - specs.kg) > Math.max(0.0005, Math.min(value, specs.kg) * 0.01))
        weightConflict = true;
      if (
        value &&
        value > 0 &&
        Number.isFinite(value) &&
        (replace || !specs[name])
      ) {
        specs[name] = value;
        fields[name] = node;
        source[name] = area + " · " + k;
      }
    };
    if (k.includes("weight")) return put(pkg ? "kg" : "itemKg", weight(v, pkg));
    const unitScale = (u: string) => {
      const t = u.toLowerCase();
      if (t.startsWith("cm") || t.startsWith("centimet")) return 1;
      if (t.startsWith("mm") || t.startsWith("millimet")) return 0.1;
      if (t === "m" || t.startsWith("met")) return 100;
      if (t === "ft" || t.startsWith("f") || /^['′’]$/.test(t)) return 30.48;
      return 2.54;
    };
    const qMark = `["″”'′’]`;
    const axis = `(?:th|[ldwhbt])`;
    const unitWord = `(?:inches|inch|in\\b|feet|foot|ft\\b|cm|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|met(?:er|re)s?|m\\b)`;
    const sidePat = `(\\d+(?:\\.\\d+)?)\\s*(?:(${qMark}|${unitWord})\\s*${axis}?|${axis})?`;
    const tailPat = `(\\d+(?:\\.\\d+)?)\\s*(?:${axis}?\\s*(${unitWord})|(${qMark})(?:\\s*${axis})?)(?=\\s*(?:;|$|\\())`;
    const triplePattern = new RegExp(`^${sidePat}\\s*[×x]\\s*${sidePat}\\s*[×x]\\s*${tailPat}`, "i");
    const m3 = v.match(triplePattern);
    if (m3) {
      const shared = m3[6] || m3[7];
      const scales = [
        unitScale(m3[2] || shared),
        unitScale(m3[4] || shared),
        unitScale(shared),
      ];
      const nums = [+m3[1], +m3[3], +m3[5]];
      if (pkg) {
        comparePackage(nums.map((n, i) => n * scales[i]));
        const alternate = v.slice(m3[0].length).match(/^\s*\(([^()]+)\)/);
        const alt = alternate?.[1].trim().match(triplePattern);
        if (alt) {
          const u = alt[6] || alt[7];
          comparePackage([+alt[1] * unitScale(alt[2] || u),
            +alt[3] * unitScale(alt[4] || u), +alt[5] * unitScale(u)]);
        }
      }
      const hKey = pkg ? "h" : "itemh";
      const upgradePartial = !specs[hKey];
      ["l", "w", "h"].forEach((a, i) =>
        put(pkg ? a : "item" + a, nums[i] * scales[i], upgradePartial),
      );
    } else {
      const m2 = v.match(new RegExp(`^${sidePat}\\s*[×x]\\s*${tailPat}`, "i"));
      if (m2) {
        const shared = m2[4] || m2[5];
        const scales = [unitScale(m2[2] || shared), unitScale(shared)];
        const nums = [+m2[1], +m2[3]];
        ["l", "w"].forEach((a, i) =>
          put(pkg ? a : "item" + a, nums[i] * scales[i]),
        );
      }
    }
    if (v.includes(";"))
      put(pkg ? "kg" : "itemKg", weight(v.slice(v.indexOf(";") + 1), pkg));
  }
  for (const row of doc.querySelectorAll(
    "#productDetails_feature_div tr,#productDetails_detailBullets_sections1 tr,#productDetails_detailBullets_sections2 tr,#productDetails_techSpec_section_1 tr,#productDetails_techSpec_section_2 tr,#productDetailsTable tr,#prodDetails tr,#technicalSpecifications_section_1 tr,#technicalSpecifications_section_2 tr,#productOverview_feature_div tr,#voyagerNorthstarBTF tr,#voyagerAccordian_feature_div tr,#voyager-ns-desktop-side-sheet-container tr",
  )) {
    const cells = row.querySelectorAll("th,td");
    if (
      cells.length === 2 &&
      !hidden(cells[0], true) &&
      !hidden(cells[1], true)
    )
      read(
        clean(cells[0].textContent),
        clean(cells[1].textContent),
        "详情表",
        cells[1],
      );
  }
  for (const fact of doc.querySelectorAll(
    "#productFactsDesktop_feature_div .product-facts-detail",
  )) {
    const cols = fact.querySelectorAll(".a-col-left,.a-col-right");
    if (cols.length === 2 && !hidden(cols[0], true) && !hidden(cols[1], true))
      read(
        clean(cols[0].textContent),
        clean(cols[1].textContent),
        "商品参数",
        cols[1],
      );
  }
  for (const li of doc.querySelectorAll(
    "#detailBullets_feature_div li,#detailBulletsWrapper_feature_div li,#detail-bullets li",
  )) {
    if (hidden(li)) continue;
    const [k, ...v] = clean(li.textContent).split(":");
    read(k, v.join(":").trim(), "详情列表", li);
  }
  const packageConflicts: ("l" | "w" | "h" | "kg")[] = [];
  if (dimensionConflict) packageConflicts.push("l", "w", "h");
  if (weightConflict) packageConflicts.push("kg");
  for (const key of packageConflicts) {
    delete specs[key];
    delete source[key];
    delete fields[key];
  }
  if (ambiguousPackageWeight && !specs.kg) {
    // An ambiguous measured weight requires confirmation. Avoid silently
    // replacing it with a product-only estimate.
    delete specs.itemKg;
    delete source.itemKg;
    delete fields.itemKg;
  }
  // Read only Amazon's own product details. Keep the department and each
  // ranked subcategory separate. "See Top 100" links are not additional ranks.
  const bsr: string[] = [];
  if (market === "US" || market === "DE" || market === "UK") {
    for (const node of doc.querySelectorAll(
      "#SalesRank,#detailBulletsWrapper_feature_div li,#detailBullets_feature_div li,#detail-bullets li,#productDetails_feature_div tr,#productDetails_detailBullets_sections1 tr,#productDetails_detailBullets_sections2 tr,#productDetails_techSpec_section_1 tr,#productDetailsTable tr,#prodDetails tr,#voyagerNorthstarBTF tr,#voyagerAccordian_feature_div tr,#voyager-ns-desktop-side-sheet-container tr",
    )) {
      const rank = clean(node.textContent);
      const isRankRow =
        node.id === "SalesRank" ||
        (market === "US"
          ? /^Best Sellers? Rank\s*:?\s*#/i.test(rank)
          : /^(?:Best Sellers? Rank|Amazon Bestseller-Rang)\s*:?\s*(?:#|Nr\.?\s*)?[\d.,]+/i.test(
              rank,
            ));
      if (!isRankRow) continue;
      const list = rank
        .replace(/\(\s*(?:See|Siehe)\s+Top 100 in [^)]*\)/gi, " ")
        .replace(/^(?:Best Sellers? Rank|Amazon Bestseller-Rang)\s*:?\s*/i, "");
      const pattern =
        market === "US"
          ? /#[\d,]+\s+in\s+([^#]+)/gi
          : /(?:Nr\.?\s*|#)?[\d.,]+\s+in\s+(.+?)(?=\s+(?:(?:Nr\.?\s*|#)[\d.,]+|[\d.,]+\s+in\s)|$)/gi;
      for (const match of list.matchAll(pattern)) {
        const name = clean(match[1]);
        if (name && name.length < 160 && !bsr.includes(name)) bsr.push(name);
      }
      if (bsr.length) {
        source.bsr =
          node.tagName === "TR"
            ? "详情表 · Best Sellers Rank"
            : "商品详情 · Best Sellers Rank";
        break;
      }
    }
  }
  // Inline twister headers can retain the old color after an AJAX change.
  // Prefer the checked swatch when its ASIN agrees with the purchase box.
  const variantParts = new Set<string>();
  for (const header of doc.querySelectorAll(
    "[id^=inline-twister-expanded-dimension-text-]",
  )) {
    const row = header.closest("[id^=inline-twister-row-]");
    const checked = row
      ?.querySelector('[role="radio"][aria-checked="true"]')
      ?.closest("li[data-asin]");
    const selected = id(checked?.getAttribute("data-asin"));
    if (selected && selected !== asin) continue;
    const label =
      selected &&
      clean(checked?.querySelector("img[alt]")?.getAttribute("alt"));
    if (label) source.variant = "已选色卡与 ASIN 匹配";
    const part = label || clean(header.textContent);
    if (part) variantParts.add(part);
  }
  if (!variantParts.size) {
    for (const el of doc.querySelectorAll(
      "[id^=variation_] .selection,#twister .a-button-selected img[alt]",
    )) {
      const part = clean(el.getAttribute("alt") || el.textContent);
      if (part) variantParts.add(part);
    }
  }
  const variant = Array.from(variantParts).join(" / ");
  const ships = txt(
    '#fulfillerInfoFeature_feature_div .offer-display-feature-text-message,#tabular-buybox [tabular-attribute-name="Ships from"] .tabular-buybox-text,#tabular-buybox [tabular-attribute-name="Versandt von"] .tabular-buybox-text,#tabular-buybox [tabular-attribute-name="Dispatches from"] .tabular-buybox-text',
  );
  const fulfillment =
    /^(amazon(?:\.(?:com|de|co\.uk))?|amazon eu s\.a\.r\.l\.?)$/i.test(ships)
      ? "Amazon 配送"
      : ships
        ? "第三方发货 · " + ships.slice(0, 45)
        : "";
  if (
    !/^https:\/\/(?:m\.media-amazon\.com|images[-\w]*\.ssl-images-amazon\.com)\//.test(
      image,
    )
  )
    image = "";
  for (const [k, v] of Object.entries({
    title,
    image,
    category,
    variant,
    fulfillment,
  }))
    if (v && !source[k]) source[k] = "商品详情 DOM";
  // Isolated-world identity survives repeated executeScript calls. A newly
  // rendered equal price is different from an untouched previous offer.
  const world = doc as Document & { __fpaNodes?: WeakMap<Node, string> };
  const nodes = (world.__fpaNodes ??= new WeakMap());
  function stamp(node?: Node | null) {
    if (!node) return "";
    if (!nodes.has(node)) nodes.set(node, Math.random().toString(36).slice(2));
    return nodes.get(node)!;
  }
  return {
    conflict,
    hasTwister: !!q(twister),
    confirmedSelection:
      !!box || !!(current && (swatches.has(current) || multiDimAligned)),
    stamps: Object.fromEntries(
      Object.entries(fields).map(([key, node]) => [
        key,
        stamp(node.firstChild || node),
      ]),
    ),
    market,
    asin,
    path,
    currency,
    title,
    image,
    category,
    bsr,
    variant,
    fulfillment,
    price,
    displayPrice,
    specs,
    packageConflicts,
    notes,
    source,
  };
}
export type Product = NonNullable<ReturnType<typeof extract>>;
