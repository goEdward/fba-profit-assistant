import { applyRates } from "../storage/personal";
import { useState, useEffect, useRef } from "react";
import { useProduct } from "./useProduct";
import { Preferences } from "./Settings";
import { Worksheet } from "./Worksheet";
import {
  defaults,
  settingsKey,
  settingsSchema,
  splitSettings,
  mergeSettings,
  parcelSchema,
  type Settings,
  type Parcel,
} from "../storage/model";
import { refresh, type FX } from "../storage/fx";

export function App({ onClose }: { onClose?: () => void }) {
  const [mini, minimize] = useState(false);
  const floating = !!onClose;
  const x = useProduct(floating);
  const preview = !!x && x.market !== "US";
  const panel = useRef<HTMLElement>(null);
  const [s, update] = useState<Settings>(defaults);
  const [cache, save] = useState<FX>(),
    [status, note] = useState(""),
    [error, warn] = useState("");
  const [show, toggle] = useState(false),
    [ready, ok] = useState(false);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [show, mini, x?.asin]);
  const key = settingsKey("US");
  function load(old?: FX, force = false) {
    note("检查中…");
    (floating
      ? chrome.runtime
          .sendMessage({ kind: "fx", force })
          .then((v: FX | null) => {
            if (!v) throw Error();
            return v;
          })
      : refresh(old, force)
    )
      .then((data) => {
        save(data);
        note("");
      })
      .catch(() => note(old ? "请求失败 · 沿用缓存" : "请求失败 · 请手填"));
  }
  useEffect(() => {
    chrome.storage.local
      .get([key, "fx"])
      .then(async (data) => {
        const parsed = settingsSchema.safeParse(data[key] ?? defaults());
        if (parsed.success) {
          const local =
            !parsed.data.initialized && chrome.runtime?.sendMessage
              ? await chrome.runtime
                  .sendMessage({ kind: "rates" })
                  .catch(() => null)
              : null;
          const next = applyRates(parsed.data, local);
          update(next);
          if (next !== parsed.data)
            void chrome.storage.local
              .set({ [key]: next })
              .catch(() => warn("预设保存失败"));
        } else warn("配置格式异常，暂用默认值");
        const old = data.fx as FX | undefined;
        save(old);
        ok(true);
      })
      .catch(() => warn("无法读取本地配置"));
  }, []);
  const sku = x?.market === "US" ? x.asin : "";
  const parcelKey = "parcels:US:" + sku;
  const [local, setLocal] = useState<{ key: string; rows: Parcel[] }>({
    key: "",
    rows: [],
  });
  useEffect(() => {
    let active = true;
    if (!sku) {
      setLocal({ key: parcelKey, rows: [] });
      return;
    }
    chrome.storage.local
      .get(parcelKey)
      .then((data) => {
        if (!active) return;
        const list = parcelSchema.array().safeParse(data[parcelKey] ?? []);
        if (!list.success) warn("此商品装箱信息无效，需重新填写");
        setLocal({ key: parcelKey, rows: list.data ?? [] });
      })
      .catch(() => {
        if (active) {
          warn("读取装箱信息失败");
          setLocal({ key: parcelKey, rows: [] });
        }
      });
    return () => {
      active = false;
    };
  }, [parcelKey]);
  const scoped = mergeSettings(s, local.key === parcelKey ? local.rows : []);
  const set = (v: Settings) => {
    const { common, parcels } = splitSettings(v);
    update(common);
    setLocal({ key: parcelKey, rows: parcels });
    const checked = settingsSchema.safeParse(v);
    if (!checked.success) {
      warn("尚未保存 · 请检查 " + checked.error.issues[0].path.join(" / "));
      return;
    }
    if (s.fx && !v.fx) load(cache);
    warn("");
    const saved = splitSettings(checked.data);
    const changes: Record<string, unknown> = { [key]: saved.common };
    if (
      sku &&
      JSON.stringify(local.rows) !== JSON.stringify(parcels) &&
      (local.rows.length ||
        parcels.some(
          (a) =>
            a.singleShipment ||
            a.units !== 1 ||
            a.boxes !== 1 ||
            a.tare ||
            a.fixed !== undefined ||
            a.gross ||
            a.width ||
            a.height ||
            a.length,
        ))
    )
      changes[parcelKey] = saved.parcels;
    chrome.storage.local.set(changes).catch(() => warn("保存失败，请检查空间"));
  };
  useEffect(() => {
    if (!ready || s.fx || preview) return;
    const timer = setInterval(() => load(cache), 3600000);
    return () => clearInterval(timer);
  }, [ready, s.fx, cache, preview]);
  useEffect(() => {
    if (preview) {
      toggle(false);
      return;
    }
    if (ready && !s.fx && (x || !floating)) load(cache);
  }, [ready, preview, !!x]);
  const expired = cache && Date.now() - Date.parse(cache.date) > 4 * 86400000;
  const rate = s.fx ?? cache?.rate;
  const fx =
    rate && rate > 0 && s.spread >= 0 && s.spread < 100
      ? rate * (1 - s.spread / 100)
      : undefined;
  return (
    <main
      ref={panel}
      className={mini ? "mini" : ""}
      data-theme={s.dark ? "dark" : "light"}
    >
      <header>
        <div className="brand">
          <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
            <rect width="32" height="32" rx="9" fill="#086957" />
            <path
              d="M7 22V10h18M7 21l7-7 5 5 6-7"
              stroke="white"
              strokeWidth="2.3"
              fill="none"
            />
          </svg>
          <b>FBA 选品</b>
          <small>{show ? "US" : (x?.market ?? "US")}</small>
        </div>
        <div className="buttons">
          <button
            title="切换主题"
            onClick={() => set({ ...scoped, dark: !s.dark })}
          >
            {s.dark ? "浅色" : "深色"}
          </button>
          {!preview && (
            <button
              className="primary"
              onClick={() => {
                minimize(false);
                toggle(!show);
                if (!floating) window.scrollTo(0, 0);
              }}
            >
              {show ? "返回测算" : "设置"}
            </button>
          )}
          {floating && (
            <>
              <button
                className="win"
                title={mini ? "展开" : "最小化"}
                onClick={() => minimize(!mini)}
              >
                {mini ? "＋" : "−"}
              </button>
              <button className="win" title="关闭浮窗" onClick={onClose}>
                ×
              </button>
            </>
          )}
        </div>
      </header>
      {!preview && (
        <div className="fx" onClick={() => toggle(true)}>
          $1 ≈ {fx ? "¥" + fx.toFixed(4) : "待填汇率"} ·{" "}
          {s.fx
            ? "手动结算"
            : (cache?.date ?? "自动") +
              " " +
              (expired ? "已过期 " : "") +
              status}{" "}
          {s.spread ? "· 已扣 " + s.spread + "%" : ""}
        </div>
      )}
      {error && <p className="alert">{error}</p>}
      {ready && local.key === parcelKey && (
        <>
          <div hidden={show}>
            <Worksheet
              key={x?.market + (x?.asin ?? "manual")}
              floating={floating}
              product={x}
              s={scoped}
              fx={fx}
              settings={() => {
                toggle(true);
                if (!floating) window.scrollTo(0, 0);
              }}
            />
          </div>
          {show && (
            <Preferences
              sku={sku}
              s={scoped}
              set={set}
              fx={cache}
              refresh={() => load(cache, true)}
              status={status}
            />
          )}
        </>
      )}
      {!preview && (
        <footer>本地估算 · 贡献利润不含未配置的固定成本与所得税</footer>
      )}
    </main>
  );
}
