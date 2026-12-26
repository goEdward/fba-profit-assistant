import { describe, it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { extract } from "../src/extraction/amazon";
import { feeCategory, resolveCategory } from "../src/extraction/category";
import { builtinFor, MARKETS, ratesMarket } from "../src/rates";
import {
  commission,
  delivery,
  placementEstimate,
  seasonalFees,
  storage,
  weightBand,
} from "../src/calculations/fees";
import { freight } from "../src/calculations/freight";
import {
  fillMissingDimsFromWeight,
  getSizeTierOptions,
  resolveEstimatedTier,
} from "../src/calculations/package";
import { quote } from "../src/calculations/profit";
import { base, defaults, settingsKey, type Input } from "../src/storage/model";
import { fxKey } from "../src/storage/fx";
import { applyRates, upgradeBuiltinRates } from "../src/storage/personal";

const doc = (body: string, url: string) =>
  new JSDOM(`<!doctype html><body>${body}</body>`, { url }).window.document;

const deRates = builtinFor("DE");
const ukRates = builtinFor("UK");

describe("DE/UK rate cards & defaults", () => {
  it("loads official DE and UK rate cards with zero placement fees", () => {
    expect(ratesMarket(deRates)).toBe("DE");
    expect(ratesMarket(ukRates)).toBe("UK");
    expect(deRates.placement).toEqual([]);
    expect(ukRates.placement).toEqual([]);
    expect(MARKETS.DE.hasPlacement).toBe(false);
    expect(MARKETS.UK.hasPlacement).toBe(false);
    expect(MARKETS.US.hasPlacement).toBe(true);
    expect(defaults("DE")).toMatchObject({ vat: 19, dsf: 0, cep: false });
    expect(defaults("UK")).toMatchObject({ vat: 20, dsf: 2 });
    expect(defaults("UK").cep).toBeUndefined();
    expect(defaults("US").vat).toBeUndefined();
    expect(defaults("US").dsf).toBeUndefined();
    expect(settingsKey("US")).toBe("config:US");
    expect(settingsKey("DE")).toBe("config:DE");
    expect(settingsKey("UK")).toBe("config:UK");
    expect(fxKey("USD")).toBe("fx");
    expect(fxKey("EUR")).toBe("fx:EUR");
    expect(fxKey("GBP")).toBe("fx:GBP");
  });

  it("applies market-specific local rates without affecting US", () => {
    const local = { ocean: 12, air: 48, DE: { ocean: 16, air: 56 }, UK: { ocean: 18, air: 60 } };
    const us = applyRates(defaults("US"), local, "US");
    const de = applyRates(defaults("DE"), local, "DE");
    const uk = applyRates(defaults("UK"), local, "UK");
    expect(us.routes[0].perKg).toBe(12);
    expect(de.routes[0].perKg).toBe(16);
    expect(uk.routes[0].perKg).toBe(18);
    expect(de.routes[1].perKg).toBe(56);
    expect(uk.routes[1].perKg).toBe(60);
  });
});

describe("DE/UK DOM extraction & categories", () => {
  it("extracts DE German price formats, specs, BSR, and fulfillment", () => {
    const a = extract(
      doc(
        `<input id="ASIN" value="B0DE000001">
        <div id="corePrice_feature_div"><span class="a-price priceToPay"><span class="a-offscreen">1.299,99 €</span></span></div>
        <div id="wayfinding-breadcrumbs_feature_div"><a>Küche, Haushalt &amp; Wohnen</a><a>Kochen &amp; Backen</a></div>
        <div id="detailBullets_feature_div">
          <li>Paketabmessungen : 30,5 x 20,0 x 10,5 Zentimeter; 1,25 Kilogramm</li>
          <li>Amazon Bestseller-Rang: Nr. 1.234 in Küche, Haushalt &amp; Wohnen (Siehe Top 100 in Küche, Haushalt &amp; Wohnen) Nr. 15 in Bratpfannen</li>
        </div>
        <div id="tabular-buybox"><div tabular-attribute-name="Versandt von"><span class="tabular-buybox-text">Amazon</span></div></div>`,
        "https://www.amazon.de/dp/B0DE000001",
      ),
    )!;
    expect(a.market).toBe("DE");
    expect(a.currency).toBe("EUR");
    expect(a.price).toBe(1299.99);
    expect(a.specs).toMatchObject({ l: 30.5, w: 20, h: 10.5, kg: 1.25 });
    expect(a.bsr).toEqual(["Küche, Haushalt & Wohnen", "Bratpfannen"]);
    expect(a.fulfillment).toBe("Amazon 配送");
    expect(resolveCategory(a.category, a.bsr, "DE").automatic).toBe("厨房用品");
  });

  it("extracts UK GBP price, Parcel Dimensions, Boxed-product Weight, and BSR", () => {
    const a = extract(
      doc(
        `<input id="ASIN" value="B0UK000001">
        <div id="corePrice_feature_div"><span class="a-price priceToPay"><span class="a-offscreen">£19.99</span></span></div>
        <div id="wayfinding-breadcrumbs_feature_div"><a>Home &amp; Kitchen</a><a>Home Accessories</a><a>Candles</a></div>
        <table id="prodDetails">
          <tr><th>Parcel Dimensions</th><td>24 x 16 x 6 centimetres</td></tr>
          <tr><th>Boxed-product Weight</th><td>320 g</td></tr>
          <tr><th>Best Sellers Rank</th><td>452 in Home &amp; Kitchen (See Top 100 in Home &amp; Kitchen) 12 in Candles</td></tr>
        </table>
        <div id="tabular-buybox"><div tabular-attribute-name="Dispatches from"><span class="tabular-buybox-text">Amazon.co.uk</span></div></div>`,
        "https://www.amazon.co.uk/dp/B0UK000001",
      ),
    )!;
    expect(a.market).toBe("UK");
    expect(a.currency).toBe("GBP");
    expect(a.price).toBe(19.99);
    expect(a.specs).toMatchObject({ l: 24, w: 16, h: 6, kg: 0.32 });
    expect(a.bsr).toEqual(["Home & Kitchen", "Candles"]);
    expect(a.fulfillment).toBe("Amazon 配送");
    expect(resolveCategory(a.category, a.bsr, "UK").automatic).toBe("家居用品");
  });

  it("reads DE/UK specs inside collapsed Voyager #prodDetails expander sections", () => {
    const a = extract(
      doc(
        `<input id="ASIN" value="B008YETL18">
        <div id="corePrice_feature_div"><span class="a-price apex-pricetopay-value"><span class="a-offscreen">11,49 €</span></span></div>
        <div id="prodDetails">
          <div id="productDetails_expanderSectionTables">
            <div data-expanded="false" class="a-expander-content a-expander-extend-content" style="display:none">
              <table class="a-keyvalue prodDetTable">
                <tr><th>Item Weight</th><td>500 g</td></tr>
                <tr><th>Product Dimensions</th><td>10 x 6 x 20 cm</td></tr>
              </table>
            </div>
          </div>
        </div>`,
        "https://www.amazon.de/dp/B008YETL18",
      ),
    )!;
    expect(a.price).toBe(11.49);
    expect(a.specs).toMatchObject({ iteml: 10, itemw: 6, itemh: 20, itemKg: 0.5 });
  });

  it("rejects mismatched currency on UK and DE storefronts", () => {
    const ukUsd = extract(
      doc(
        `<div id="corePrice_feature_div"><span class="a-price priceToPay"><span class="a-offscreen">$19.99</span></span></div>`,
        "https://www.amazon.co.uk/dp/B0UK000002",
      ),
    )!;
    expect(ukUsd.price).toBeUndefined();
    expect(ukUsd.displayPrice).toBe("$19.99");

    const deGbp = extract(
      doc(
        `<div id="corePrice_feature_div"><span class="a-price priceToPay"><span class="a-offscreen">£15.00</span></span></div>`,
        "https://www.amazon.de/dp/B0DE000002",
      ),
    )!;
    expect(deGbp.price).toBeUndefined();
    expect(deGbp.displayPrice).toBe("£15.00");
  });

  it("extracts axis-labeled 3D (D x W x H) and partial 2D (L x W) dimensions without guessing missing height", () => {
    const de3d = extract(
      doc(
        `<input id="ASIN" value="B09CHJYY2X">
        <div id="prodDetails"><table>
          <tr><th>Item Dimensions D x W x H</th><td>11D x 11W x 11H centimetres</td></tr>
          <tr><th>Item Weight</th><td>990 g</td></tr>
        </table></div>`,
        "https://www.amazon.de/dp/B09CHJYY2X",
      ),
    )!;
    expect(de3d.specs).toMatchObject({
      iteml: 11,
      itemw: 11,
      itemh: 11,
      itemKg: 0.99,
    });

    const uk2d = extract(
      doc(
        `<input id="ASIN" value="B01J6RN7KW">
        <div id="wayfinding-breadcrumbs_feature_div"><a>Home &amp; Kitchen</a><a>Cooking &amp; Dining</a><a>Kitchen Tools &amp; Gadgets</a><a>Spatulas &amp; Turners</a><a>Spatulas</a></div>
        <div id="corePrice_feature_div"><span class="a-price priceToPay"><span class="a-offscreen">£6.32</span></span></div>
        <table id="productOverview_feature_div"><tr><td>Product dimensions</td><td>26L x 2W centimetres</td></tr></table>
        <div id="prodDetails"><table>
          <tr><th>Best Sellers Rank</th><td>5,698 in Home &amp; Kitchen (See Top 100 in Home &amp; Kitchen) 8 in Spatulas</td></tr>
          <tr><th>Item Dimensions L x W</th><td>26L x 2W centimetres</td></tr>
          <tr><th>Item Weight</th><td>161 g</td></tr>
        </table></div>`,
        "https://www.amazon.co.uk/dp/B01J6RN7KW",
      ),
    )!;
    expect(uk2d.price).toBe(6.32);
    expect(uk2d.specs).toEqual({ iteml: 26, itemw: 2, itemKg: 0.161 });
    expect(uk2d.specs.itemh).toBeUndefined();
    const cat = resolveCategory(uk2d.category, uk2d.bsr, "UK");
    expect(cat.conflict).toBe(false);
    expect(cat.automatic).toBe("厨房用品");

    // Even an unlisted kitchen/textile BSR leaf under Home & Kitchen must not
    // conflict with a specific breadcrumb branch.
    const obscure = resolveCategory(
      "Home & Kitchen › Cooking & Dining › Pastry Tools › Pastry Brushes",
      ["Home & Kitchen", "Pastry Brushes"],
      "UK",
    );
    expect(obscure.conflict).toBe(false);
    expect(obscure.automatic).toBe("厨房用品");
  });

  it("maps DE/UK categories accurately including VMS, Home Textiles, Pet Food, Clothing", () => {
    expect(feeCategory("Drogerie & Körperpflege › Vitamine & Nahrungsergänzung", "DE")).toBe("营养保健");
    expect(feeCategory("Drogerie & Körperpflege › Hautpflege", "DE")).toBe("美容健康");
    expect(feeCategory("Küche, Haushalt & Wohnen › Bettwäsche", "DE")).toBe("家居织物");
    expect(feeCategory("Küche, Haushalt & Wohnen › Wohnaccessoires", "DE")).toBe("家居用品");
    expect(feeCategory("Küche, Haushalt & Wohnen", "DE")).toBe("");
    expect(feeCategory("Haustier › Hunde › Futter", "DE")).toBe("宠物食品服饰");
    expect(feeCategory("Haustier › Hunde › Spielzeug", "DE")).toBe("宠物普通");
    expect(feeCategory("Mode › Damen › Bekleidung › Jacken", "DE")).toBe("服装配饰");
    expect(feeCategory("Baumarkt › Handwerkzeug", "DE")).toBe("工具家装");
    expect(feeCategory("Fashion › Women › Shoes › Boots", "UK")).toBe("鞋靴");
    expect(feeCategory("DIY & Tools › Power Tools", "UK")).toBe("工具家装");
    expect(feeCategory("Electronics & Photo › Accessories › Cables", "UK")).toBe("电子配件");
    expect(feeCategory("Computers & Accessories › Monitors", "UK")).toBe("电脑");
  });
});

describe("DE/UK FBA delivery, referral, and storage engines", () => {
  const deItem = (over: Partial<Input> = {}): Input => ({
    ...base("DE"),
    date: "2026-06-01",
    price: 25,
    cat: "家居用品",
    l: 28,
    w: 24,
    h: 8,
    kg: 0.35,
    ...over,
  });

  const ukItem = (over: Partial<Input> = {}): Input => ({
    ...base("UK"),
    date: "2026-06-01",
    price: 25,
    cat: "家居用品",
    l: 28,
    w: 24,
    h: 8,
    kg: 0.35,
    ...over,
  });

  it("computes DE envelopes, low-price thresholds, CEP discount, and fuel surcharges", () => {
    // Light envelope 20g, price €15 (low-price) before fuel (Mar 2026) -> €1.87 DE Only, €1.61 CEP
    const envLow = delivery(
      deItem({ date: "2026-03-01", price: 15, l: 20, w: 15, h: 2, kg: 0.02 }),
      deRates,
    );
    expect(envLow.name).toBe("轻型信封");
    expect(envLow.low).toBe(true);
    expect(envLow.fee).toBe(1.87);
    expect(envLow.fuel).toBe(0);
    expect(envLow.total).toBe(1.87);

    const envLowCep = delivery(
      deItem({ date: "2026-03-01", price: 15, l: 20, w: 15, h: 2, kg: 0.02 }),
      deRates,
      undefined,
      { cep: true },
    );
    expect(envLowCep.fee).toBe(1.61);
    expect(envLowCep.cepApplied).toBe(true);

    // Same envelope at €25 (non-low-price) in May 2026 (1.5% fuel) -> €2.33 + 1.5% = €2.36
    const envStd = delivery(
      deItem({ date: "2026-05-01", price: 25, l: 20, w: 15, h: 2, kg: 0.02 }),
      deRates,
    );
    expect(envStd.low).toBe(false);
    expect(envStd.fee).toBe(2.33);
    expect(envStd.fuel).toBe(0.03);
    expect(envStd.total).toBe(2.36);

    // Restricted category (Beauty) at €15 -> NOT low-price (restricted to ≤€11 in 2026)
    // 18x14x7 cm -> dimG = 352.8g <= 400g, outside 33x23x6 envelope -> Small Parcel ≤400g = €3.39
    const restricted = delivery(
      deItem({ date: "2026-03-01", price: 15, cat: "美容健康", l: 18, w: 14, h: 7, kg: 0.35 }),
      deRates,
    );
    expect(restricted.low).toBe(false);
    expect(restricted.excluded).toBe(true);
    expect(restricted.fee).toBe(3.39); // Small Parcel ≤400g non-low-price

    // Same Beauty item at €11 -> Low-Price Small Parcel ≤400g = €3.25
    const restrictedLow = delivery(
      deItem({ date: "2026-03-01", price: 11, cat: "美容健康", l: 18, w: 14, h: 7, kg: 0.35 }),
      deRates,
    );
    expect(restrictedLow.low).toBe(true);
    expect(restrictedLow.fee).toBe(3.25);

    // Nov 2026 Festive Peak + 2% fuel surcharge
    const peakStd = delivery(
      deItem({ date: "2026-11-15", price: 25, l: 18, w: 14, h: 7, kg: 0.35 }),
      deRates,
    );
    expect(peakStd.fee).toBe(3.6); // Festive peak Small Parcel ≤400g
    expect(peakStd.fuel).toBe(0.07); // 2% of 3.60 = 0.072 -> 0.07
    expect(peakStd.total).toBe(3.67);
    expect(weightBand(peakStd).label).toContain("400 g");
  });

  it("applies EU Selected Categories per-100g pricing & Festive Peak apparel exemption", () => {
    // DE Apparel Small Parcel 1 (35x25x7, outside 33x23x6 envelope), 350g -> 100g base + 3x100g steps
    // Peak (Nov 2026) apparel exempt -> uses non-peak €3.30 + 3 * €0.05 = €3.45!
    const peakApparel = delivery(
      deItem({ date: "2026-11-15", price: 30, cat: "服装配饰", l: 30, w: 24, h: 7, kg: 0.35 }),
      deRates,
    );
    expect(peakApparel.name).toBe("服装小包裹 1");
    expect(peakApparel.fee).toBe(3.45);
    expect(peakApparel.fuel).toBe(0.07);

    // Non-apparel Selected Category (Shoes) in Peak -> pays peak €3.51 + 3 * €0.05 = €3.66
    const peakShoes = delivery(
      deItem({ date: "2026-11-15", price: 30, cat: "鞋靴", l: 30, w: 24, h: 7, kg: 0.35 }),
      deRates,
    );
    expect(peakShoes.name).toBe("特定品类小包裹 1");
    expect(peakShoes.fee).toBe(3.66);
  });

  it("computes UK delivery, dim weight /5000, dangerous goods, and oversize", () => {
    // UK Small Parcel dim weight: 35*25*10/5000 = 1.75 kg = 1750 g > 500 g unit weight -> ≤1900 g tier (£3.25)
    const dimParcel = delivery(
      ukItem({ date: "2026-03-01", price: 30, l: 35, w: 25, h: 10, kg: 0.5 }),
      ukRates,
    );
    expect(dimParcel.name).toBe("小包裹");
    expect(dimParcel.fee).toBe(3.25);

    // Dangerous goods adds £0.10
    const dgParcel = delivery(
      ukItem({ date: "2026-03-01", price: 30, type: "danger", l: 35, w: 25, h: 10, kg: 0.5 }),
      ukRates,
    );
    expect(dgParcel.fee).toBe(3.35);

    // UK Low-Price Small Parcel ≤400g at £18 in Nov 2026 (Low-Price exempt from peak: £2.70 + 2% fuel = £2.75)
    const ukLow = delivery(
      ukItem({ date: "2026-11-15", price: 18, l: 18, w: 14, h: 7, kg: 0.35 }),
      ukRates,
    );
    expect(ukLow.low).toBe(true);
    expect(ukLow.fee).toBe(2.7);
    expect(ukLow.fuel).toBe(0.05);
    expect(ukLow.total).toBe(2.75);

    // UK Standard Small Parcel ≤400g at £25 in Nov 2026 (Festive Peak £3.11 + 2% fuel = £3.17)
    const ukPeakStd = delivery(
      ukItem({ date: "2026-11-15", price: 25, l: 18, w: 14, h: 7, kg: 0.35 }),
      ukRates,
    );
    expect(ukPeakStd.low).toBe(false);
    expect(ukPeakStd.fee).toBe(3.11);
    expect(ukPeakStd.fuel).toBe(0.06);
    expect(ukPeakStd.total).toBe(3.17);

    // DE Special Oversize does NOT receive CEP discount
    const specialDe = delivery(
      deItem({ date: "2026-03-01", price: 200, l: 180, w: 40, h: 40, kg: 25 }),
      deRates,
      undefined,
      { cep: true },
    );
    expect(specialDe.name).toBe("特殊大件");
    expect(specialDe.fee).toBe(21.3);
    expect(specialDe.cepApplied).toBe(false);
  });

  it("computes DE & UK tiered referral fees including Clothing tail and minimums", () => {
    // DE Clothing: ≤€15 -> 5%, ≤€20 -> 10%, €20-45 -> 15%, >€45 -> 15% up to 45 + 7% above 45
    expect(commission(15, "服装配饰", deRates, "2026-06-01")).toBe(0.75);
    expect(commission(20, "服装配饰", deRates, "2026-06-01")).toBe(2.0);
    expect(commission(40, "服装配饰", deRates, "2026-06-01")).toBe(6.0);
    expect(commission(65, "服装配饰", deRates, "2026-06-01")).toBe(8.15); // 45*15% + 20*7% = 6.75 + 1.40

    // UK Clothing tail threshold is £40
    expect(commission(60, "服装配饰", ukRates, "2026-06-01")).toBe(7.4); // 40*15% + 20*7% = 6.00 + 1.40

    // Home 8% ≤20, 15% >20; min €0.30 / £0.25
    expect(commission(20, "家居用品", deRates, "2026-06-01")).toBe(1.6);
    expect(commission(20.01, "家居用品", deRates, "2026-06-01")).toBe(3.0);
    expect(commission(2, "家居用品", deRates, "2026-06-01")).toBe(0.3);
    expect(commission(2, "家居用品", ukRates, "2026-06-01")).toBe(0.25);

    // VMS & Grocery 5% ≤10, 15% >10
    expect(commission(10, "营养保健", deRates, "2026-06-01")).toBe(0.5);
    expect(commission(12, "营养保健", deRates, "2026-06-01")).toBe(1.8);
  });

  it("computes DE m³ and UK ft³ monthly storage with fashion discounts", () => {
    // 25 x 20 x 10 cm = 5000 cm³ = 0.005 m³
    // 31 days in July 2026 (non-peak): DE standard = €27.54/m³/month -> 0.005 * 27.54 = €0.1377
    const deStd = storage(
      deItem({ date: "2026-08-01", l: 25, w: 20, h: 10, kg: 0.5 }),
      deRates,
      31,
      0,
    );
    expect(deStd.cost).toBeCloseTo(0.005 * 27.54, 4);

    // DE Fashion discount in July: €19.99/m³/month
    const deFashion = storage(
      deItem({ date: "2026-08-01", cat: "服装配饰", l: 25, w: 20, h: 10, kg: 0.5 }),
      deRates,
      31,
      0,
    );
    expect(deFashion.cost).toBeCloseTo(0.005 * 19.99, 4);

    // UK ft³ storage in July: £0.76/ft³/month
    const cuFt = (25 * 20 * 10) / 30.48 ** 3;
    const ukStd = storage(
      ukItem({ date: "2026-08-01", l: 25, w: 20, h: 10, kg: 0.5 }),
      ukRates,
      31,
      0,
    );
    expect(ukStd.cost).toBeCloseTo(cuFt * 0.76, 4);
  });

  it("uses market tax defaults for blanks and preserves explicit zero", () => {
    const s = { ...defaults("UK"), vat: undefined, dsf: undefined };
    const q = quote(ukItem(), s, ukRates, s.routes[0], 9.2);
    expect([q.vatRate, q.dsfRate]).toEqual([20, 2]);
    const zero = quote(ukItem({ vat: 0 }), { ...s, dsf: 0 }, ukRates, s.routes[0], 9.2);
    expect([zero.vatCost, zero.dsfCost]).toEqual([0, 0]);
    const de = { ...defaults("DE"), vat: undefined };
    expect(quote(deItem(), de, deRates, de.routes[0], 7.8).vatRate).toBe(19);
  });

  it("calculates full DE & UK quotes with VAT, UK 2% DSF, zero placement, and breakEven", () => {
    expect(placementEstimate(deItem(), deRates)).toBeUndefined();
    expect(placementEstimate(ukItem(), ukRates)).toBeUndefined();

    const deSettings = defaults("DE");
    deSettings.routes[0].method = "max";
    deSettings.routes[0].perKg = 15;
    const qDe = quote(
      deItem({ date: "2026-11-15", price: 19.99, buy: 25 }),
      deSettings,
      deRates,
      deSettings.routes[0],
      7.8,
    );
    expect(qDe.placement).toBe(0);
    expect(qDe.vatCost).toBeCloseTo((19.99 * 19) / 119, 6);
    expect(qDe.dsfCost).toBe(0);
    expect(qDe.actual).toBeDefined();
    expect(qDe.breakEven).toBeGreaterThan(0);
    expect(qDe.cap(20)).toBeGreaterThan(0);

    // Per-item reduced VAT override (7% DE reduced rate) increases purchase cap
    const qDeReduced = quote(
      deItem({ date: "2026-11-15", price: 19.99, vat: 7, buy: 25 }),
      deSettings,
      deRates,
      deSettings.routes[0],
      7.8,
    );
    expect(qDeReduced.vatCost).toBeCloseTo((19.99 * 7) / 107, 6);
    expect(qDeReduced.cap(20)).toBeGreaterThan(qDe.cap(20));

    // UK includes 20% VAT + 2% DSF on (referral + fba)
    const ukSettings = defaults("UK");
    ukSettings.routes[0].method = "max";
    ukSettings.routes[0].perKg = 16;
    const qUk = quote(
      ukItem({ date: "2026-11-15", price: 24.99, buy: 30 }),
      ukSettings,
      ukRates,
      ukSettings.routes[0],
      9.2,
    );
    expect(qUk.placement).toBe(0);
    expect(qUk.vatCost).toBeCloseTo((24.99 * 20) / 120, 6);
    expect(qUk.dsfCost).toBeCloseTo((qUk.referral + qUk.fba) * 0.02, 6);
    expect(qUk.actual).toBeDefined();
    expect(qUk.cap(20)).toBeGreaterThan(0);

    // Seasonal fees returns all periods including 2026 peak & 2027 baseline
    const seasons = seasonalFees(deItem({ date: "2026-11-15" }), deRates, "2026-11-15");
    expect(seasons.length).toBeGreaterThanOrEqual(4);
    expect(seasons.filter((s) => s.selected).length).toBe(1);
  });

  it("defaults DE & UK to 卡航 + 空运 two-channel layout with built-in rates", () => {
    const usDef = defaults("US");
    expect(usDef.routes.slice(0, 2).map((r) => [r.name, r.perKg, r.divisor])).toEqual([
      ["美森海派", 25, 6000],
      ["空派", 79, 6000],
    ]);

    const deDef = defaults("DE");
    expect(deDef.routes.map((r) => [r.id, r.name, r.method, r.perKg])).toEqual([
      ["sea", "德国卡航", "max", 24],
      ["air", "德国空运", "max", 46],
    ]);
    const deInit = applyRates(deDef, { DE: { ocean: 26, air: 52 } }, "DE");
    expect(deInit.initialized).toBe(true);
    expect(deInit.routes.map((r) => [r.name, r.perKg, r.divisor])).toEqual([
      ["德国卡航", 26, 6000],
      ["德国空运", 52, 6000],
    ]);

    const ukDef = defaults("UK");
    expect(ukDef.routes.map((r) => [r.id, r.name, r.method, r.perKg])).toEqual([
      ["sea", "英国卡航", "max", 24],
      ["air", "英国空运", "max", 34],
    ]);
    const ukInit = applyRates(ukDef, { UK: { ocean: 26, air: 49 } }, "UK");
    expect(ukInit.initialized).toBe(true);
    expect(ukInit.routes.map((r) => [r.name, r.perKg, r.divisor])).toEqual([
      ["英国卡航", 26, 6000],
      ["英国空运", 49, 6000],
    ]);
  });

  it("upgrades stored previous built-in freight rates without overwriting custom rates", () => {
    const oldUs = {
      ...defaults("US"),
      dark: true,
      routes: defaults("US").routes.map((r) =>
        r.id === "sea" ? { ...r, perKg: 19 } : r.id === "air" ? { ...r, perKg: 75 } : r,
      ),
    };
    const nextUs = upgradeBuiltinRates(oldUs, "US");
    expect(nextUs.dark).toBe(true);
    expect(nextUs.routes.slice(0, 2).map((r) => r.perKg)).toEqual([25, 79]);

    const oldDe = {
      ...defaults("DE"),
      routes: defaults("DE").routes.map((r) =>
        r.id === "sea" ? { ...r, perKg: 25 } : r.id === "air" ? { ...r, perKg: 50 } : r,
      ),
    };
    expect(upgradeBuiltinRates(oldDe, "DE").routes.map((r) => r.perKg)).toEqual([24, 46]);

    const saved = { ...oldDe, initialized: true };
    expect(upgradeBuiltinRates(saved, "DE")).toBe(saved);

    const oldUk = {
      ...defaults("UK"),
      routes: defaults("UK").routes.map((r) =>
        r.id === "sea" ? { ...r, perKg: 25 } : r.id === "air" ? { ...r, perKg: 48 } : r,
      ),
    };
    expect(upgradeBuiltinRates(oldUk, "UK").routes.map((r) => r.perKg)).toEqual([24, 34]);

    const customUs = {
      ...defaults("US"),
      routes: defaults("US").routes.map((r) =>
        r.id === "sea" ? { ...r, perKg: 20 } : r.id === "air" ? { ...r, perKg: 80 } : r,
      ),
    };
    expect(upgradeBuiltinRates(customUs, "US")).toBe(customUs);
    const partialCustom = {
      ...defaults("US"),
      routes: defaults("US").routes.map((r) =>
        r.id === "sea" ? { ...r, perKg: 19 } : r.id === "air" ? { ...r, perKg: 80 } : r,
      ),
    };
    expect(upgradeBuiltinRates(partialCustom, "US")).toBe(partialCustom);
  });

  it("reports volumetric vs gross weight and winning billing basis for freight and FBA", () => {
    const ukDef = defaults("UK");
    // Volume-heavy item: 19×19×8 cm, 10 g -> freight dimKg 0.4813 (/6000), FBA dimKg 0.5776 (/5000)
    const volPack = { l: 19, w: 19, h: 8, kg: 0.01 };
    const volFreight = freight(ukDef.routes[0], volPack);
    expect(volFreight.by).toBe("体积重");
    expect(volFreight.dimKg).toBeCloseTo((19 * 19 * 8) / 6000, 5);
    expect(volFreight.actualKg).toBeCloseTo(0.01, 5);
    const volFba = delivery(ukItem({ ...volPack, price: 37.49 }), ukRates);
    expect(volFba.chargeBy).toBe("体积重");
    expect(volFba.dimKg).toBeCloseTo((19 * 19 * 8) / 5000, 5);
    expect(volFba.unitKg).toBeCloseTo(0.01, 5);

    // Dense item: 11×11×11 cm, 990 g -> freight dimKg 0.2218 (/6000), FBA dimKg 0.2662 (/5000) -> gross weight wins
    const deDef = defaults("DE");
    const densePack = { l: 11, w: 11, h: 11, kg: 0.99 };
    const denseFreight = freight(deDef.routes[0], densePack);
    expect(denseFreight.by).toBe("毛重");
    expect(denseFreight.dimKg).toBeCloseTo((11 * 11 * 11) / 6000, 5);
    expect(denseFreight.actualKg).toBeCloseTo(0.99, 5);
    const denseFba = delivery(deItem({ ...densePack, price: 25 }), deRates);
    expect(denseFba.chargeBy).toBe("毛重");
    expect(denseFba.dimKg).toBeCloseTo((11 * 11 * 11) / 5000, 5);
    expect(denseFba.unitKg).toBeCloseTo(0.99, 5);
  });

  it("supports bidirectional partial-spec estimation (weight-only or dims-only) with partial remarks", () => {
    const ukDef = defaults("UK");
    // Weight-only (like B01J6RN7KW: 26×2×? cm, 161 g, £6.32 Kitchen)
    const weightOnly = ukItem({
      l: 26,
      w: 2,
      h: undefined,
      kg: 0.161,
      price: 6.32,
      cat: "厨房用品",
      date: "2026-12-22",
    });
    expect(() => freight(ukDef.routes[0], weightOnly)).toThrow();
    expect(() => delivery(weightOnly, ukRates)).toThrow();
    const fW = freight(ukDef.routes[0], weightOnly, { allowPartial: true });
    expect(fW.partial).toBe("缺尺寸");
    expect(fW.by).toBe("毛重");
    expect(fW.cost).toBeCloseTo(0.161 * 24, 2);
    const dW = delivery(weightOnly, ukRates, undefined, { allowPartial: true });
    expect(dW.partial).toBe("缺尺寸");
    expect(dW.chargeBy).toBe("毛重");
    expect(dW.low).toBe(true);
    const sW = storage(weightOnly, ukRates, 30, 0, { allowPartial: true });
    expect(sW.cost).toBe(0);
    expect(sW.partial).toBe("缺尺寸");
    const qW = quote(weightOnly, ukDef, ukRates, ukDef.routes[0], 8.57, {
      allowPartial: true,
    });
    expect(qW.cap(30)).toBeDefined();

    // Dims-only (24×16×6 cm, missing weight)
    const dimsOnly = ukItem({
      l: 24,
      w: 16,
      h: 6,
      kg: undefined,
      price: 25,
      cat: "家居用品",
      date: "2026-12-22",
    });
    const fD = freight(ukDef.routes[0], dimsOnly, { allowPartial: true });
    expect(fD.partial).toBe("缺毛重");
    expect(fD.by).toBe("体积重");
    expect(fD.cost).toBeCloseTo(((24 * 16 * 6) / 6000) * 24, 2);
    const dD = delivery(dimsOnly, ukRates, undefined, { allowPartial: true });
    expect(dD.partial).toBe("缺毛重");
    expect(dD.chargeBy).toBe("体积重");
    const sD = storage(dimsOnly, ukRates, 30, 0, { allowPartial: true });
    expect(sD.cost).toBeGreaterThan(0);
    expect(sD.partial).toBe("缺毛重");
    const qD = quote(dimsOnly, ukDef, ukRates, ukDef.routes[0], 8.57, {
      allowPartial: true,
    });
    expect(qD.cap(30)).toBeGreaterThan(0);
  });

  it("auto-fills 1..3 missing dimensions maximizing volume < gross weight (/6000) within tier bounds", () => {
    // 2 known edges (B01J6RN7KW: 26×2×?, 161 g, /6000)
    const oneMissing = fillMissingDimsFromWeight({ l: 26, w: 2, kg: 0.161 }, 6000);
    expect(oneMissing.derived).toEqual(["h"]);
    expect(oneMissing.pack.l).toBe(26);
    expect(oneMissing.pack.w).toBe(2);
    expect(oneMissing.pack.h).toBe(18.5);
    expect((26 * 2 * oneMissing.pack.h!) / 6000).toBeLessThan(0.161);

    // 1 known edge (l = 30, 500 g, /6000) maximizes volume (30*10.1*9.9 = 2999.7 < 3000)
    const twoMissing = fillMissingDimsFromWeight({ l: 30, kg: 0.5 }, 6000);
    expect(twoMissing.derived).toEqual(["w", "h"]);
    expect(twoMissing.pack.w).toBe(10.1);
    expect(twoMissing.pack.h).toBe(9.9);
    expect((30 * twoMissing.pack.w! * twoMissing.pack.h!) / 6000).toBeLessThan(0.5);
    expect(30 * twoMissing.pack.w! * twoMissing.pack.h!).toBeGreaterThan(2990);

    // 0 known edges (500 g, default /6000) bounded to EU Small Parcel [35,25,12]
    const euSmall = fillMissingDimsFromWeight({ kg: 0.5 }, 6000, [35, 25, 12]);
    expect(euSmall.derived).toEqual(["l", "w", "h"]);
    expect(euSmall.pack).toMatchObject({ l: 15.8, w: 15.8, h: 12 });
    expect((15.8 * 15.8 * 12) / 6000).toBeLessThan(0.5);

    // 0 known edges (500 g) bounded to EU Envelope [33,23,6]
    const euEnv = fillMissingDimsFromWeight({ kg: 0.5 }, 6000, [33, 23, 6]);
    expect(euEnv.pack).toMatchObject({ l: 22.4, w: 22.3, h: 6 });
    expect((22.4 * 22.3 * 6) / 6000).toBeLessThan(0.5);

    // 0 known edges (500 g) bounded to EU Standard Parcel [45,34,26]
    const allMissing = fillMissingDimsFromWeight({ kg: 0.5 }, 6000, [45, 34, 26]);
    expect(allMissing.derived).toEqual(["l", "w", "h"]);
    expect(allMissing.pack).toMatchObject({ l: 14.4, w: 14.4, h: 14.4 });
    expect((14.4 ** 3) / 6000).toBeLessThan(0.5);

    // Exact box volume tie (1.75 kg * 6000 = 10500 = 35*25*12) nudges down strictly < kg
    const boxTie = fillMissingDimsFromWeight({ kg: 1.75 }, 6000, [35, 25, 12]);
    expect((boxTie.pack.l! * boxTie.pack.w! * boxTie.pack.h!) / 6000).toBeLessThan(1.75);

    // Exact boundary stays strictly less than gross weight
    const exactBoundary = fillMissingDimsFromWeight({ l: 10, w: 10, kg: 0.2 }, 6000);
    expect(exactBoundary.derived).toEqual(["h"]);
    expect(exactBoundary.pack.h).toBe(11.9);
    expect((10 * 10 * exactBoundary.pack.h!) / 6000).toBeLessThan(0.2);

    // Default derived sides clamp to [1.5, 60] cm
    const tooThin = fillMissingDimsFromWeight({ l: 30, w: 20, kg: 0.1 }, 6000);
    expect(tooThin.pack.h).toBe(1.5);
    const tinyWeight = fillMissingDimsFromWeight({ kg: 0.0005 }, 6000);
    expect(tinyWeight.pack).toMatchObject({ l: 1.5, w: 1.5, h: 1.5 });
    const hugeWeight = fillMissingDimsFromWeight({ kg: 50 }, 6000);
    expect(hugeWeight.pack).toMatchObject({ l: 60, w: 60, h: 60 });
    const hugeOneSide = fillMissingDimsFromWeight({ l: 10, w: 10, kg: 20 }, 6000);
    expect(hugeOneSide.pack.h).toBe(60);

    // Full dims untouched
    const complete = fillMissingDimsFromWeight({ l: 20, w: 15, h: 10, kg: 0.5 }, 6000);
    expect(complete.derived).toEqual([]);
  });

  it("never defaults estimated dims to Envelope (DE/UK) or Small Standard (US) and lets user pick tier", () => {
    const ukRule = builtinFor("UK").delivery[1];
    const usRule = builtinFor("US").delivery[1];

    // UK B01J6RN7KW (26×2×?, 161 g): default is small (小包裹), NOT envelope!
    const ukOpts = getSizeTierOptions({ l: 26, w: 2, kg: 0.161 }, ukRule);
    expect(ukOpts.map((o) => [o.id, o.disabled])).toEqual([
      ["envelope", false],
      ["small", false],
      ["large", false],
    ]);
    expect(resolveEstimatedTier(ukOpts, undefined, ukRule)).toBe("small");
    expect(resolveEstimatedTier(ukOpts, "envelope", ukRule)).toBe("envelope");
    expect(resolveEstimatedTier(ukOpts, "large", ukRule)).toBe("large");

    const ukBase = {
      ...base("UK"),
      date: "2026-12-20",
      price: 6.32,
      cat: "厨房用品",
      l: 26,
      w: 2,
      h: 18.5,
      kg: 0.161,
    };
    const ukSmall = delivery(ukBase, builtinFor("UK"), undefined, {
      sizeTier: "small",
    });
    expect(ukSmall.name).toBe("低价小包裹");
    expect(ukSmall.total).toBe(2.75);

    const ukEnv = delivery(ukBase, builtinFor("UK"), undefined, {
      sizeTier: "envelope",
    });
    expect(ukEnv.name).toBe("标准信封");
    expect(ukEnv.total).toBe(1.76);

    const ukLarge = delivery(ukBase, builtinFor("UK"), undefined, {
      sizeTier: "large",
    });
    expect(ukLarge.name).toBe("标准包裹");
    expect(ukLarge.total).toBeGreaterThan(ukSmall.total);

    // US thin missing-height item (25×1.5×?, 200 g): default is large (大标), NOT small (小标)!
    const usOpts = getSizeTierOptions({ l: 25, w: 1.5, kg: 0.2 }, usRule);
    expect(usOpts.map((o) => [o.id, o.disabled])).toEqual([
      ["small", false],
      ["large", false],
    ]);
    expect(resolveEstimatedTier(usOpts, undefined, usRule)).toBe("large");
    expect(resolveEstimatedTier(usOpts, "small", usRule)).toBe("small");

    const usBase = {
      ...base("US"),
      date: "2026-12-20",
      price: 19.99,
      cat: "家居用品",
      l: 25,
      w: 1.5,
      h: 20,
      kg: 0.2,
    };
    const usLarge = delivery(usBase, builtinFor("US"), undefined, {
      sizeTier: "large",
    });
    const usSmall = delivery(usBase, builtinFor("US"), undefined, {
      sizeTier: "small",
    });
    expect(usLarge.name).toBe("大标");
    expect(usSmall.name).toBe("小标");
    expect(usLarge.total).toBeGreaterThan(usSmall.total);
    expect(
      placementEstimate(usBase, builtinFor("US"), { sizeTier: "large" }),
    ).toBeGreaterThan(
      placementEstimate(usBase, builtinFor("US"), { sizeTier: "small" })!,
    );
  });
});
