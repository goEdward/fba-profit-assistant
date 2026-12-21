import { build } from "esbuild";
const worker = (
  await build({
    entryPoints: ["src/storage/changes.ts"],
    bundle: true,
    format: "iife",
    globalName: "mockWriter",
    write: false,
  })
).outputFiles[0].text;
export function connect(w) {
  const listeners = new Set();
  w.chrome.storage.onChanged = {
    addListener(fn) {
      listeners.add(fn);
    },
    removeListener(fn) {
      listeners.delete(fn);
    },
  };
  const local = w.chrome.storage.local;
  const set = local.set,
    remove = local.remove;
  const emit = (obj) => listeners.forEach((fn) => fn(obj, "local"));
  local.set = async (obj) => {
    await set(obj);
    emit(
      Object.fromEntries(
        Object.entries(obj).map(([k, newValue]) => [k, { newValue }]),
      ),
    );
  };
  local.remove = async (k) => {
    await remove(k);
    emit({ [k]: {} });
  };
  const writer = w.eval(worker + ";mockWriter");
  const runtime = (w.chrome.runtime ??= {});
  const send = runtime.sendMessage;
  runtime.sendMessage = async (m) =>
    m.kind === "change"
      ? {
          ok: true,
          value: await writer.enqueue(JSON.parse(JSON.stringify(m.change))),
        }
      : send?.(m);
}
