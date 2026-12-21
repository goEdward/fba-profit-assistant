import { it, expect, vi } from "vitest";
import { defaults, mergeSettings } from "../src/storage/model";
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
