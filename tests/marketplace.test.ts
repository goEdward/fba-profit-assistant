import { it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { extract } from "../src/extraction/amazon";
import { feeCategory } from "../src/extraction/category";
import {
  commission,
  delivery,
  placementEstimate,
  storage,
} from "../src/calculations/fees";
import { base } from "../src/storage/model";
import { builtin } from "../src/rates";
// US public page snapshots. Expected values freeze the local model, not the seller's bill.
const samples = [
  {
    asin: "B0DS6MBN7J",
    category:
      "Health & Household›Vitamins, Minerals & Supplements›Vitamins›Vitamin D3 & K2 Combinations",
    price: 9.99,
    cat: "美容健康",
    commission: 0.8,
    pack: "6.26 x 3.27 x 2.99 inches; 14.39 ounces",
    fba: 4.21,
    storage: 0.08,
    placement: 0.5,
  },
  {
    asin: "B08PY3Q8XS",
    category: "Grocery & Gourmet Food›Beverages›Tea›Green›Matcha",
    price: 25.99,
    cat: "食品",
    commission: 3.9,
    pack: "10.04 x 6.93 x 3.15 inches; 1 pounds",
    fba: 6.1,
    storage: 0.3,
    placement: 0.6,
  },
  {
    asin: "B0C7GFK353",
    category: "Clothing, Shoes & Jewelry›Women›Clothing›Active›Leggings",
    price: 28.99,
    cat: "服装配饰",
    commission: 4.93,
    pack: "11.34 x 10.12 x 3.54 inches; 1.48 pounds",
    fba: 7.62,
    storage: 0.55,
    placement: 0.6,
  },
  {
    asin: "B0H5S3VH2P",
    category: "Clothing, Shoes & Jewelry›Women›Jewelry›Earrings›Hoop",
    price: 51.99,
    cat: "珠宝",
    commission: 10.4,
    pack: "2 x 2 x 0.5 inches; 0.16 ounces",
    fba: 3.9,
    storage: 0,
    placement: 0.32,
  },
  {
    asin: "B0F4JPZGPY",
    category:
      "Clothing, Shoes & Jewelry›Women›Shoes›Athletic›Running›Road Running",
    price: 109.95,
    cat: "鞋靴",
    commission: 16.49,
    pack: "14 x 8.25 x 5.12 inches; 1.5 pounds",
    fba: 8.54,
    storage: 0.8,
    placement: 0.76,
  },
  {
    asin: "B0DYPJ3TC9",
    category:
      "Baby Products›Baby Care›Pacifiers, Teethers & Teething Relief›Pacifier Accessories",
    price: 5.99,
    cat: "母婴",
    commission: 0.48,
  },
  {
    asin: "B0F8J1CKR4",
    category:
      "Pet Supplies›Dogs›Litter & Housebreaking›Pooper Scoopers & Bags›Bags",
    price: 7.99,
    cat: "宠物普通",
    commission: 1.2,
  },
  {
    asin: "B0G4M33ZH5",
    category:
      "Clothing, Shoes & Jewelry›Women›Clothing›Tops, Tees & Blouses›Tanks & Camis",
    price: 8.99,
    cat: "服装配饰",
    commission: 0.45,
  },
  {
    asin: "B0CLDP3NRR",
    category:
      "Clothing, Shoes & Jewelry›Sport Specific Clothing›Running›Men›Socks",
    price: 9.99,
    cat: "服装配饰",
    commission: 0.5,
  },
  {
    asin: "B0BPXQ2PR5",
    category: "Grocery & Gourmet Food›Beverages›Tea›Green›Matcha",
    price: 14.99,
    cat: "食品",
    commission: 1.2,
  },
  {
    asin: "B004QF0TFQ",
    category:
      "Clothing, Shoes & Jewelry›Men›Clothing›Socks & Hosiery›Socks›Calf Socks",
    price: 15,
    cat: "服装配饰",
    commission: 0.75,
  },
  {
    asin: "B09XH2BTRF",
    category: "Clothing, Shoes & Jewelry›Women›Clothing›Leggings",
    price: 15.99,
    cat: "服装配饰",
    commission: 1.6,
  },
  {
    asin: "B0002TOZ1E",
    category:
      "Clothing, Shoes & Jewelry›Men›Clothing›Active›Athletic Socks›Crew Socks",
    price: 19.2,
    cat: "服装配饰",
    commission: 1.92,
  },
  {
    asin: "B09C88QVHL",
    category:
      "Sports & Outdoors›Sports›Tennis & Racquet Sports›Pickleball›Paddles",
    price: 50.96,
    cat: "运动户外",
    commission: 7.64,
  },
  {
    asin: "B09RWZ1TRG",
    category:
      "Clothing, Shoes & Jewelry›Women›Handbags & Wallets›Crossbody Bags",
    price: 87.44,
    cat: "箱包",
    commission: 13.12,
  },
  {
    asin: "B06XX65GS1",
    category:
      "Health & Household›Diet & Sports Nutrition›Sports Nutrition›Protein›Whey",
    price: 99.99,
    cat: "美容健康",
    commission: 15,
  },
  {
    asin: "B07GC7H3KP",
    category: "Clothing, Shoes & Jewelry›Women›Jewelry›Earrings›Hoop",
    price: 145.99,
    cat: "珠宝",
    commission: 29.2,
  },
  {
    asin: "B0D3WBXVP9",
    category: "Clothing, Shoes & Jewelry›Men›Watches›Wrist Watches",
    price: 421,
    cat: "钟表",
    commission: 67.36,
  },
];
it.each(samples)("US 2026-12-20 商品快照 $asin", (sample) => {
  const dom = new JSDOM(
    '<div id="wayfinding-breadcrumbs_feature_div"></div><span id="price_inside_buybox"></span><div id="detailBullets_feature_div"><ul><li></li></ul></div>',
    { url: "https://www.amazon.com/dp/" + sample.asin },
  );
  const doc = dom.window.document;
  doc.querySelector("div")!.textContent = sample.category;
  doc.querySelector("span")!.textContent = "$" + sample.price.toFixed(2);
  if (sample.pack)
    doc.querySelector("li")!.textContent =
      "Package Dimensions : " + sample.pack;
  const x = extract(doc)!;
  dom.window.close();
  const cat = feeCategory(x.category);
  expect(cat).toBe(sample.cat);
  expect(x.price).toBe(sample.price);
  const p = { ...base(), date: "2026-12-20", cat, price: x.price!, ...x.specs };
  expect(commission(p.price, cat, builtin, p.date)).toBe(sample.commission);
  if (!sample.pack) {
    expect(() => delivery(p, builtin)).toThrow("缺包装");
    return;
  }
  expect(delivery(p, builtin).total).toBe(sample.fba);
  expect(placementEstimate(p, builtin)).toBe(sample.placement);
  expect(+storage(p, builtin, 30, 0).cost.toFixed(2)).toBe(sample.storage);
});
