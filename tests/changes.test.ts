import { it, expect, vi } from "vitest";
import { defaults, mergeSettings } from "../src/storage/model";
import { builtins, rateSchema } from "../src/rates";
import { enqueue } from "../src/storage/changes";
it("交错保存合并主题、汇率、渠道、商品修正和装箱，导入不改装箱", async () => {
  const sku = "B000000001",
    key = "item:US:" + sku,
    pk = "parcels:US:" + sku;
  const original = [
    {
      id: "sea",
      units: 20,
      boxes: 3,
      tare: 1.2,
      length: 40,
      width: 30,
      height: 20,
      gross: 9,
      fixed: 4.25,
    },
  ];
  const data: Record<string, any> = { [pk]: original };
  const writes: string[] = [];
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async () => structuredClone(data),
        set: async (v: object) => {
          writes.push(...Object.keys(v));
          Object.assign(data, v);
        },
      },
    },
  });
  try {
    const before = mergeSettings(defaults(), original);
    const update = (after: typeof before) =>
      enqueue({ type: "settings", before, after, sku });
    await Promise.all([
      update({ ...before, ad: 12, fx: 6.88 }),
      update({ ...before, dark: true }),
      update({
        ...before,
        routes: before.routes.map((r) => ({ ...r, perKg: 20 })),
      }),
      enqueue({
        type: "item",
        key,
        before: {},
        after: { buy: 2, unitFreight: { air: 4 } },
        reset: false,
      }),
      enqueue({
        type: "item",
        key,
        before: {},
        after: { kg: 0.5, unitFreight: { sea: 1 } },
        reset: false,
      }),
    ]);
    expect(data["config:US"]).toMatchObject({ ad: 12, fx: 6.88, dark: true });
    expect(data["config:US"].routes[0].perKg).toBe(20);
    expect(data[key]).toEqual({
      buy: 2,
      kg: 0.5,
      unitFreight: { air: 4, sea: 1 },
    });
    await enqueue({ type: "import", common: defaults() });
    expect(writes).not.toContain(pk);
    expect(data[pk]).toEqual(original);
    await Promise.all([
      update({
        ...before,
        routes: before.routes.map((r) =>
          r.id === "sea" ? { ...r, boxes: 4 } : r,
        ),
      }),
      update({
        ...before,
        routes: before.routes.map((r) =>
          r.id === "sea" ? { ...r, fixed: undefined } : r,
        ),
      }),
    ]);
    expect(data[pk][0].boxes).toBe(4);
    expect(data[pk][0].fixed).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
it("仅移除目标 ASIN 损坏的装箱行", async () => {
  const sku = "B000000001",
    key = "parcels:US:" + sku;
  const good = { id: "air", units: 10, boxes: 1, tare: 0 };
  const data: Record<string, unknown> = {
    [key]: [good, { ...good, id: "sea", units: "20" }],
  };
  const set = vi.fn(async (x) => Object.assign(data, x));
  vi.stubGlobal("chrome", {
    storage: { local: { get: async () => data, set } },
  });
  try {
    await enqueue({ type: "repairParcels", sku });
    expect(set).toHaveBeenCalledWith({ [key]: [good] });
    await enqueue({ type: "repairParcels", sku });
    expect(set).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("拒绝跨站混表、币种错配、缺档，导入失败不写入", async () => {
  const { US, DE, UK } = builtins;
  expect(rateSchema.safeParse({ ...US, referral: UK.referral }).success).toBe(false);
  const foreign = structuredClone(US);
  foreign.delivery[0].currency = "GBP";
  expect(rateSchema.safeParse(foreign).success).toBe(false);
  for (const rates of [DE, UK]) {
    const incomplete = structuredClone(rates);
    const rule = incomplete.delivery[0];
    if (rule.scheme !== "eu") throw Error("expected European delivery");
    rule.parcels[0].tiers.pop();
    expect(rateSchema.safeParse(incomplete).success).toBe(false);
  }
  const set = vi.fn();
  vi.stubGlobal("chrome", { storage: { local: { set } } });
  try {
    await expect(enqueue({ type: "import", market: "US", common: { ...defaults(), rates: UK } })).rejects.toThrow();
    expect(set).not.toHaveBeenCalled();
    for (const market of ["DE", "UK", "US"] as const)
      await enqueue({ type: "import", market, common: { ...defaults(market), rates: builtins[market] } });
    expect(set).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("手填和导入的旧预设运价不被下次初始化覆盖", async () => {
  const data: Record<string, unknown> = {};
  vi.stubGlobal("chrome", { storage: { local: {
    get: async () => structuredClone(data),
    set: async (v: object) => { Object.assign(data, v); },
  } } });
  try {
    const before = defaults("DE"), after = defaults("DE");
    after.routes[0].perKg = 25;
    after.routes[1].perKg = 50;
    for (const change of [
      { type: "settings", before, after, sku: "" } as const,
      { type: "import", common: after } as const,
    ]) {
      await enqueue({ ...change, market: "DE" });
      await enqueue({ type: "init", market: "DE", rates: { DE: { ocean: 24, air: 46 } } });
      expect(data["config:DE"]).toMatchObject({ routes: after.routes });
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
