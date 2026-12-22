import { commit, watch } from "../storage/changes";
import { applyRates } from "../storage/personal";
import { useState, useEffect, useRef } from "react";
import { useProduct, type Listing } from "./useProduct";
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
  const { product: x, confirmation } = useProduct(floating);
  const [lastProduct, setLastProduct] = useState<Listing | null | undefined>(
    undefined,
  );
  useEffect(() => {
    if (x !== undefined) setLastProduct(x);
  }, [x]);
  const activeProduct = x !== undefined ? x : lastProduct;
  const preview = !!activeProduct && activeProduct.market !== "US";
  const panel = useRef<HTMLElement>(null);
  const [s, update] = useState<Settings>(defaults);
  const committedCommon = useRef<Settings>(defaults());
  const committedParcels = useRef<{ key: string; rows: Parcel[] }>({
    key: "",
    rows: [],
  });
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
          if (next !== parsed.data && local) {
            const saved = (await commit({ type: "init", rates: local })) ?? next;
            committedCommon.current = saved;
            update(saved);
          } else {
            committedCommon.current = next;
            update(next);
          }
        } else warn("配置格式异常，暂用默认值");
        const old = data.fx as FX | undefined;
        save(old);
        ok(true);
      })
      .catch(() => warn("无法读取本地配置"));
  }, []);
  const sku = activeProduct?.market === "US" ? activeProduct.asin : "";
  const parcelKey = "parcels:US:" + sku;
  const [damaged, setDamaged] = useState("");
  const [local, setLocal] = useState<{ key: string; rows: Parcel[] }>({
    key: "",
    rows: [],
  });
  useEffect(() => {
    let active = true;
    if (!sku) {
      committedParcels.current = { key: parcelKey, rows: [] };
      setLocal({ key: parcelKey, rows: [] });
      return;
    }
    chrome.storage.local
      .get(parcelKey)
      .then((data) => {
        if (!active) return;
        const list = parcelSchema.array().safeParse(data[parcelKey] ?? []);
        setDamaged(list.success ? "" : parcelKey);
        const rows = list.data ?? [];
        committedParcels.current = { key: parcelKey, rows };
        setLocal({ key: parcelKey, rows });
      })
      .catch(() => {
        if (active) {
          warn("读取装箱信息失败");
          committedParcels.current = { key: parcelKey, rows: [] };
          setLocal({ key: parcelKey, rows: [] });
        }
      });
    return () => {
      active = false;
    };
  }, [parcelKey]);
  const scoped = mergeSettings(s, local.key === parcelKey ? local.rows : []);
  useEffect(
    () =>
      watch(key, (raw) => {
        const p = settingsSchema.safeParse(raw ?? defaults());
        if (p.success) {
          committedCommon.current = p.data;
          update(p.data);
        } else warn("配置格式异常");
      }),
    [key],
  );
  useEffect(() => {
    if (!sku) return;
    return watch(parcelKey, (raw) => {
      const p = parcelSchema.array().safeParse(raw ?? []);
      if (p.success) {
        committedParcels.current = { key: parcelKey, rows: p.data };
        setLocal({ key: parcelKey, rows: p.data });
      }
      setDamaged(p.success ? "" : parcelKey);
    });
  }, [parcelKey]);
  const set = (v: Settings) => {
    const { common, parcels } = splitSettings(v);
    update(common);
    setLocal({ key: parcelKey, rows: parcels });
    const checked = settingsSchema.safeParse(v);
    if (!checked.success) {
      warn("尚未保存 · 请检查 " + checked.error.issues[0].path.join(" / "));
      return;
    }
    const baseline = mergeSettings(
      committedCommon.current,
      committedParcels.current.key === parcelKey
        ? committedParcels.current.rows
        : [],
    );
    const parcelChanged =
      JSON.stringify(splitSettings(baseline).parcels) !==
      JSON.stringify(parcels);
    if (s.fx && !v.fx) load(cache);
    warn("");
    const targetParcelKey = parcelKey;
    void commit(
      {
        type: "settings",
        before: baseline,
        after: checked.data,
        sku,
      },
      parcelChanged ? (x?.verify ?? (async () => false)) : undefined,
    )
      .then(() => {
        committedCommon.current = common;
        if (committedParcels.current.key === targetParcelKey) {
          committedParcels.current = { key: targetParcelKey, rows: parcels };
        }
      })
      .catch(() => warn("保存失败，请核对当前变体、配置和空间"));
  };
  async function importCommon(v: Settings) {
    const { common } = splitSettings(v);
    await commit({ type: "import", common });
    committedCommon.current = common;
    update(common);
    if (s.fx && !v.fx) load(cache);
    warn("");
  }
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
      {sku && damaged === parcelKey && (
        <p className="alert">
          装箱记录损坏，请先重置后重填。有效记录会保留。
          <button
            onClick={async () => {
              try {
                await commit({ type: "repairParcels", sku }, x?.verify);
                warn("");
              } catch {
                warn("重置失败，请核对变体或存储空间");
              }
            }}
          >
            重置 {sku} 损坏的装箱记录
          </button>
        </p>
      )}
      {error && <p className="alert">{error}</p>}
      {x === undefined && (
        <p className="alert">
          正在核对变体，已暂停测算和商品保存。
          {confirmation ? (
            <button onClick={confirmation.accept}>
              确认 {confirmation.asin} 当前售价 ${confirmation.price.toFixed(2)}
            </button>
          ) : (
            "若持续冲突，请刷新商品页。"
          )}
        </p>
      )}
      {activeProduct !== undefined && ready && local.key === parcelKey && (
        <>
          <div hidden={show}>
            <Worksheet
              key={
                (activeProduct?.market ?? "") +
                (activeProduct?.asin ?? "manual")
              }
              floating={floating}
              paused={x === undefined}
              product={activeProduct}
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
              key={parcelKey}
              importCommon={importCommon}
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
