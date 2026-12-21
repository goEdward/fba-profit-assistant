export interface FX {
  rate: number;
  date: string;
  updated: number;
}
export async function refresh(old?: FX, force = false) {
  if (!force && old && Date.now() - old.updated < 12 * 3600000) return old;
  const res = await fetch("https://api.frankfurter.dev/v2/rate/USD/CNY", {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Error("汇率请求失败");
  const a = await res.json();
  if (
    a.base !== "USD" ||
    a.quote !== "CNY" ||
    !Number.isFinite(a.rate) ||
    a.rate <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(a.date) ||
    !Number.isFinite(Date.parse(a.date)) ||
    Date.parse(a.date) > Date.now() + 86400000 ||
    (old && a.date < old.date)
  )
    throw Error("汇率响应异常");
  const fx: FX = { rate: a.rate, date: a.date, updated: Date.now() };
  await chrome.storage.local.set({ fx });
  return fx;
}
