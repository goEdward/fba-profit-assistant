import { expect, it, vi, afterEach } from "vitest";
import { refresh } from "../src/storage/fx";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("12 小时内不发请求", async () => {
  const cached = { rate: 7, date: "2026-10-15", updated: Date.now() };
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect(await refresh(cached)).toBe(cached);
  expect(fetch).not.toHaveBeenCalled();
});
it("币种错误或网络失败不能覆盖缓存", async () => {
  const set = vi.fn();
  vi.stubGlobal("chrome", { storage: { local: { set } } });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        date: "2026-03-10",
        base: "EUR",
        quote: "CNY",
        rate: 7,
      }),
    })
    .mockRejectedValueOnce(Error("offline"));
  vi.stubGlobal("fetch", fetch);
  await expect(refresh()).rejects.toThrow();
  await expect(refresh()).rejects.toThrow();
  expect(set).not.toHaveBeenCalled();
});
