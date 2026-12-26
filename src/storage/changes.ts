import { isSupportedMarket, type Market } from "../rates";
import {
  defaults,
  inputSchema,
  parcelSchema,
  settingsKey,
  marketSettings,
  splitSettings,
  type Input,
  type Parcel,
  type Settings,
} from "./model";
import { applyRates, upgradeBuiltinRates, type LocalRates } from "./personal";

type Change =
  | { type: "repairParcels"; sku: string; market?: Market }
  | { type: "init"; rates: LocalRates; market?: Market }
  | { type: "import"; common: Settings; market?: Market }
  | {
      type: "settings";
      before: Settings;
      after: Settings;
      sku: string;
      market?: Market;
    }
  | {
      type: "item";
      key: string;
      before: Partial<Input>;
      after: Partial<Input>;
      reset: boolean;
    };

const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
// Compute the edit relative to the sender's snapshot, then apply it to the
// latest stored object. Missing optional properties represent explicit clears.
function merge<T extends object>(current: T, before: T, after: T): T {
  const out = { ...current };
  for (const k of new Set([
    ...Object.keys(before),
    ...Object.keys(after),
  ]) as Set<keyof T>) {
    if (equal(before[k], after[k])) continue;
    if (after[k] === undefined) delete out[k];
    else out[k] = after[k];
  }
  return out;
}
function mergeRows<T extends { id: string }>(
  current: T[],
  before: T[],
  after: T[],
  parcel = false,
) {
  const rows = new Map(current.map((r) => [r.id, r]));
  if (!parcel)
    for (const row of before)
      if (!after.some((r) => r.id === row.id)) rows.delete(row.id);
  for (const row of after) {
    const prev = before.find((r) => r.id === row.id);
    if (equal(prev, row)) continue;
    if (!prev && parcel) continue;
    const latest = rows.get(row.id);
    if (!latest && prev && !parcel) throw Error("渠道已被删除");
    rows.set(row.id, prev ? merge(latest ?? prev, prev, row) : row);
  }
  return [...rows.values()];
}
export async function writeChange(c: Change) {
  const local = chrome.storage.local;
  const market: Market =
    "market" in c && isSupportedMarket(c.market) ? c.market : "US";
  if (c.type === "repairParcels") {
    if (!/^[A-Z0-9]{10}$/.test(c.sku)) throw Error("商品标识无效");
    const key = "parcels:" + market + ":" + c.sku;
    const raw = (await local.get(key))[key];
    if (raw === undefined || parcelSchema.array().safeParse(raw).success)
      return;
    const rows = Array.isArray(raw)
      ? raw.filter((row) => parcelSchema.safeParse(row).success)
      : [];
    return local.set({ [key]: rows });
  }
  if (c.type === "item") {
    if (!/^item:(?:US|DE|UK):[A-Z0-9]{10}$/.test(c.key))
      throw Error("商品标识无效");
    if (c.reset) return local.remove(c.key);
    const schema = inputSchema.partial();
    const current = schema.parse((await local.get(c.key))[c.key] ?? {});
    const next = merge(current, c.before, c.after);
    if (!equal(c.before.unitFreight, c.after.unitFreight))
      next.unitFreight = merge(
        current.unitFreight ?? {},
        c.before.unitFreight ?? {},
        c.after.unitFreight ?? {},
      );
    return local.set({ [c.key]: schema.parse(next) });
  }
  const key = settingsKey(market);
  if (c.type === "import")
    return local.set({
      [key]: {
        ...splitSettings(marketSettings[market].parse(c.common)).common,
        initialized: true,
      },
    });
  const pk =
    c.type === "settings" && /^[A-Z0-9]{10}$/.test(c.sku)
      ? "parcels:" + market + ":" + c.sku
      : "";
  const data = await local.get(pk ? [key, pk] : [key]);
  const current = marketSettings[market].parse(data[key] ?? defaults(market));
  if (c.type === "init") {
    const next = applyRates(
      upgradeBuiltinRates(current, market),
      c.rates,
      market,
    );
    if (next !== current) await local.set({ [key]: next });
    return next;
  }
  const a = splitSettings(c.before),
    b = splitSettings(c.after);
  const changes: Record<string, unknown> = {};
  if (!equal(a.common, b.common)) {
    const next = merge(current, a.common, b.common);
    next.routes = mergeRows(current.routes, a.common.routes, b.common.routes);
    if (!equal(a.common.routes, b.common.routes)) next.initialized = true;
    changes[key] = marketSettings[market].parse(next);
  }
  if (pk && !equal(a.parcels, b.parcels)) {
    const schema = parcelSchema.array();
    const rows: Parcel[] = schema.parse(data[pk] ?? []);
    const next = mergeRows(rows, a.parcels, b.parcels, true);
    if (!equal(rows, next)) changes[pk] = schema.parse(next);
  }
  if (Object.keys(changes).length) await local.set(changes);
}

let queue = Promise.resolve();
export function enqueue(change: Change) {
  const job = queue.then(() => writeChange(change));
  queue = job.then(
    () => {},
    () => {},
  );
  return job;
}
let pending = Promise.resolve();
export function commit(change: Change, verify?: () => Promise<boolean>) {
  const task = pending.then(async () => {
    if (verify && !(await verify())) throw Error("变体已变化");

    const result = await chrome.runtime.sendMessage({ kind: "change", change });
    if (!result?.ok) throw Error("保存失败");
    return result.value as Settings | undefined;
  });
  pending = task.then(
    () => {},
    () => {},
  );
  return task;
}
export function watch(key: string, update: (data: unknown) => void) {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ) => {
    if (area === "local" && changes[key]) update(changes[key].newValue);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
