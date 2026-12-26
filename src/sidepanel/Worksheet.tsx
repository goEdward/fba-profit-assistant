import { commit, watch } from "../storage/changes";
import {
  autoEstimateEnabled,
  fillMissingDimsFromWeight,
  getSizeTierOptions,
  resolveEstimatedTier,
  resolvePack,
} from "../calculations/package";
import { SeasonList } from "./Seasons";
import { DeliveryInfo, deliveryLabel } from "./DeliveryInfo";
import { resolveCategory } from "../extraction/category";
import {
  placementEstimate,
  seasonalFees,
  weightBand,
} from "../calculations/fees";
import { useEffect, useRef, useState } from "react";
import { type Listing } from "./useProduct";
import {
  base,
  today,
  inputSchema,
  productKey,
  type Input,
  type Route,
  type Settings,
  marketSettings,
} from "../storage/model";
import {
  at,
  builtinFor,
  isSupportedMarket,
  MARKETS,
  type Market,
} from "../rates";
import { quote, type Quote } from "../calculations/profit";
import { commission, delivery, storage, cents } from "../calculations/fees";
import { freight } from "../calculations/freight";
import { Num, Group, Copy } from "./controls";
const money = (n?: number) =>
  n === undefined ? "—" : (n < 0 ? "−" : "") + "¥" + Math.abs(n).toFixed(2);
const percent = (n?: number) => (n === undefined ? "—" : n.toFixed(2) + "%");
function routeRate(c: Route) {
  const extra = c.fee + c.extra;
  const suffix = extra > 0 ? `+¥${+extra.toFixed(2)}` : "";
  if (c.method === "fixed")
    return c.fixed !== undefined ? `¥${+c.fixed.toFixed(2)}/件${suffix}` : "";
  if (c.method === "cube")
    return c.perCube !== undefined
      ? `¥${+c.perCube.toFixed(2)}/方${suffix}`
      : "";
  return c.perKg !== undefined ? `¥${+c.perKg.toFixed(2)}/kg${suffix}` : "";
}
function attempt<T>(fn: () => T): { v?: T; error?: string } {
  try {
    return { v: fn() };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
const makeLabels = (sym: string) => ({
  l: "长 cm",
  w: "宽 cm",
  h: "高 cm",
  kg: "毛重 kg",
  price: "售价 " + sym,
  buy: "实际采购 ¥",
  shipping: "买家运费收入 " + sym,
  discount: "促销减价 " + sym,
  pack: "包装 ¥",
  prep: "备货贴标 ¥",
  clear: "清关尾程 ¥",
  duty: "关税 / 采购 %",
  other: "其他成本 ¥",
  platform: "特殊处理等 " + sym,
  adUnit: "单件广告 " + sym,
  coupon: "券服务费 " + sym,
  marketing: "站外营销 " + sym,
  commission: "覆盖佣金 " + sym,
  fba: "配送含燃油 " + sym,
  storage: "全期仓储 " + sym,
  placement: "入库配置 " + sym,
  vat: "VAT 税率 %",
});
type K = keyof ReturnType<typeof makeLabels>;
export function Worksheet({
  market = "US",
  product: x,
  floating = false,
  paused = false,
  s,
  fx,
  settings,
}: {
  market?: Market;
  product: Listing | null;
  floating?: boolean;
  paused?: boolean;
  s: Settings;
  fx?: number;
  settings: () => void;
}) {
  const meta = MARKETS[market];
  const sym = meta.symbol;
  const labels = makeLabels(sym);
  const usd = (n?: number) =>
    n === undefined ? "—" : (n < 0 ? "−" : "") + sym + Math.abs(n).toFixed(2);
  const lossText = (q: Quote) =>
    q.losses.map(([a, b]) => usd(a) + "–" + usd(b)).join("、");
  const [day, setDay] = useState(() => today(market));
  useEffect(() => {
    const sync = () => setDay(today(market));
    sync();
    const timer = window.setInterval(sync, 30000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [market]);
  const [help, explain] = useState(false);
  const [more, expand] = useState(false);
  const key = x ? productKey(x.market, x.asin) : "";
  // Keep unacknowledged fields over incoming storage snapshots. A write
  // only acknowledges the exact revision it sent, including explicit clears.
  type PendingField = { value: unknown; before: unknown; failed: boolean };
  const dirty = useRef(new Map<keyof Input, PendingField>());
  const [unsaved, mark] = useState<string[]>([]);
  const [patch, change] = useState<Partial<Input>>({}),
    [ready, loaded] = useState(!key),
    [fail, failed] = useState(false);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const stop = watch(key, (raw) => {
      const p = inputSchema.partial().safeParse(raw ?? {});
      if (p.success) {
        const latest = p.data;
        for (const [k, field] of dirty.current) {
          if (field.value === undefined) delete latest[k];
          else Object.assign(latest, { [k]: field.value });
        }
        change(latest);
      } else failed(true);
    });
    chrome.storage.local
      .get(key)
      .then((data) => {
        if (!live) return;
        const result = inputSchema.partial().safeParse(data[key] ?? {});
        if (result.success) change(result.data);
        else failed(true);
        loaded(true);
      })
      .catch(() => {
        failed(true);
        loaded(true);
      });
    return () => {
      live = false;
      stop();
    };
  }, [key]);
  const edit = (delta: Partial<Input>, reset = false) => {
    const next: Partial<Input> = reset ? {} : { ...patch, ...delta };
    for (const k of Object.keys(next) as (keyof Input)[])
      if (next[k] === undefined) delete next[k];
    change(next);
    if (!key) return;
    if (reset) dirty.current.clear();
    const before = { ...patch };
    const sent = new Map<keyof Input, PendingField>();
    for (const k of Object.keys(delta) as (keyof Input)[]) {
      const field = { value: next[k], before: patch[k], failed: false };
      dirty.current.set(k, field);
      sent.set(k, field);
    }
    const report = () =>
      mark(
        [...dirty.current]
          .filter(([, f]) => f.failed)
          .map(([k]) => labels[k as K] ?? k),
      );
    const ok = inputSchema.partial().safeParse(next);
    if (!ok.success) {
      for (const f of sent.values()) f.failed = true;
      report();
      return;
    }
    // Retry failed fields only on an explicit retry. Other edits must
    // neither discard a field nor resend it over a newer remote value.
    if (!reset && !sent.size)
      for (const [k, field] of dirty.current) {
        if (!field.failed) continue;
        Object.assign(before, { [k]: field.before });
        sent.set(k, field);
      }
    void commit({ type: "item", key, before, after: ok.data, reset }, x?.verify)
      .then(() => {
        for (const [k, field] of sent)
          if (dirty.current.get(k) === field) dirty.current.delete(k);
        if (reset) failed(false);
        report();
      })
      .catch(() => {
        for (const field of sent.values()) field.failed = true;
        if (reset) failed(true);
        report();
      });
  };
  const retry = unsaved.length > 0 && (
    <p className="alert">
      未保存 · {unsaved.join("、")}{" "}
      <button onClick={() => edit({})}>重试保存</button>
    </p>
  );
  if (paused) return null;
  if (!ready) return <p>读取本地修正…</p>;
  if (x && !isSupportedMarket(x.market)) {
    const spec = x.specs;
    const dims =
      spec.l && spec.w && spec.h
        ? [spec.l, spec.w, spec.h].map((v) => +v.toFixed(2)).join(" × ") + " cm"
        : "尺寸未知";
    return (
      <section className="quick overseas">
        <div className="line">
          <Copy text={x.asin}>{x.asin} ⧉</Copy>
          <small>站点币种 {x.currency}</small>
        </div>
        <p>{x.title || "未读到商品标题，请确认详情页已加载"}</p>
        {x.displayPrice && (
          <div className="line">
            <span>页面显示价</span>
            <b>{x.displayPrice}</b>
          </div>
        )}
        {x.category && <p>{x.category.split("›").slice(-2).join(" / ")}</p>}
        <p>
          销售包装 · {dims} ·{" "}
          {spec.kg ? +(spec.kg * 1000).toFixed(1) + " g" : "毛重未知"}
        </p>
        {!spec.kg && !!spec.itemKg && (
          <small>
            商品自身重量 {+(spec.itemKg * 1000).toFixed(1)} g，未用作毛重
          </small>
        )}
        <p className="alert">
          仅预览商品。当前仅支持美国（US）、德国（DE）和英国（UK）站测算，该站点暂不计算采购上限。
        </p>
      </section>
    );
  }
  const sp = x?.specs ?? {};
  const match = resolveCategory(x?.category ?? "", x?.bsr, market);
  const catAuto = match.automatic;
  const basis = match.conflict
    ? "类目冲突"
    : match.nav && match.ranked.length
      ? "导航与 BSR 一致"
      : match.nav
        ? "按页面分类"
        : match.ranked.length
          ? "按 BSR 分类"
          : "证据不足";

  const {
    pack: rawPack,
    approx: autoSpecs,
    missing: missingSpecs,
    available,
  } = resolvePack(sp, patch, autoEstimateEnabled(s), x?.packageConflicts);
  const unresolved = missingSpecs.filter((k) => x?.packageConflicts?.includes(k));
  const r = s.rates ?? builtinFor(market);
  const rule = at(r.delivery, patch.date ?? day),
    ref = at(r.referral, patch.date ?? day);
  const routeDivisors = s.routes
    .filter(
      (c) =>
        !c.carton &&
        c.method !== "fixed" &&
        c.method !== "cube" &&
        c.method !== "actual" &&
        c.divisor > 0,
    )
    .map((c) => c.divisor);
  const deriveDivisor = routeDivisors.length
    ? Math.min(...routeDivisors)
    : 6000;
  const hasApproxDims = autoSpecs.some(
    (k) => k === "l" || k === "w" || k === "h",
  );
  const missingRawDims = (["l", "w", "h"] as const).some(
    (k) => !(rawPack[k] && rawPack[k]! > 0),
  );
  const willDeriveDims = !unresolved.length && missingRawDims && !!(rawPack.kg && rawPack.kg > 0);
  const isEstimatedDims = willDeriveDims || hasApproxDims;
  const tierOptions = isEstimatedDims ? getSizeTierOptions(rawPack, rule) : [];
  const activeEstTier = isEstimatedDims
    ? resolveEstimatedTier(tierOptions, patch.estTier, rule)
    : undefined;
  const activeTierOpt = tierOptions.find((o) => o.id === activeEstTier);
  const activeTierName = activeTierOpt
    ? `${activeTierOpt.label}（${activeTierOpt.sublabel}）`
    : "大件";
  const { pack, derived: derivedDims } = unresolved.length
    ? { pack: rawPack, derived: [] }
    : fillMissingDimsFromWeight(rawPack, deriveDivisor, activeTierOpt?.maxCm);
  const values = {
    ...base(market),
    date: day,
    price: x?.price,
    cat: catAuto,
    ...patch,
    l: pack.l,
    w: pack.w,
    h: pack.h,
    kg: pack.kg,
    approx: autoSpecs,
  };
  const specNames = { l: "长", w: "宽", h: "高", kg: "毛重" } as const;
  const estimatedFields = autoSpecs.map((k) => specNames[k]).join("、");
  const derivedFieldNames = derivedDims.map((k) => specNames[k]).join("、");
  const derivedDimValues = derivedDims
    .map((k) => (values[k] !== undefined ? +values[k]!.toPrecision(6) : ""))
    .filter(Boolean)
    .join("×");
  const derivedVolKg =
    values.l && values.w && values.h
      ? (values.l * values.w * values.h) / deriveDivisor
      : undefined;
  const hitMinSideFloor =
    derivedDims.length > 0 &&
    values.kg !== undefined &&
    derivedVolKg !== undefined &&
    derivedVolKg >= values.kg - 1e-9;
  const derivedNote = derivedDims.length
    ? `估算尺寸（非真实 · 按${activeTierName}）：${derivedFieldNames}（${derivedDimValues} cm）为按毛重反推补齐（${hitMinSideFloor ? "已触发单边最小 1.5 cm 下限，按 /" + deriveDivisor + " 体积重已超毛重" : "按 /" + deriveDivisor + " 体积重＜毛重且体积尽可能大，单边 1.5–60 cm"}），并非真实尺寸，请手动核对完善。`
    : "";
  const hasFullDims = !!(
    values.l &&
    values.w &&
    values.h &&
    Math.min(values.l, values.w, values.h) > 0
  );
  const hasKg = !!(values.kg && values.kg > 0);
  const partialMode: "缺尺寸" | "缺毛重" | undefined =
    hasKg && !hasFullDims ? "缺尺寸" : hasFullDims && !hasKg ? "缺毛重" : undefined;
  const missingDimNames = (["l", "w", "h"] as const)
    .filter((k) => !(values[k] && values[k]! > 0))
    .map((k) => specNames[k])
    .join("、");
  const partialNote = unresolved.length
    ? ""
    : partialMode === "缺尺寸"
      ? `缺包装尺寸（还缺${missingDimNames}）：已暂按毛重估算头程与 FBA，仓储暂按 0（未判体积重与超规），补齐尺寸后自动重算。`
      : partialMode === "缺毛重"
        ? "缺包装毛重：已暂按体积重估算头程与 FBA（若实重更重会增加费用），补齐毛重后自动重算。"
        : "";
  const calcOpts =
    partialMode || activeEstTier
      ? {
          allowPartial: !!partialMode,
          sizeTier: activeEstTier,
        }
      : undefined;
  const parsed = inputSchema.safeParse(values);
  const p = parsed.data;
  const validSettings = marketSettings[market].safeParse(s);
  const deliveryOpts =
    s.cep || partialMode || activeEstTier
      ? {
          cep: !!s.cep,
          allowPartial: !!partialMode,
          sizeTier: activeEstTier,
        }
      : undefined;
  const autoPlacement = meta.hasPlacement && !unresolved.length
    ? placementEstimate(values, r, calcOpts)
    : undefined;
  const placement = meta.hasPlacement
    ? (values.placement ?? s.placement ?? autoPlacement)
    : 0;
  const placementSource =
    values.placement !== undefined
      ? "手填"
      : s.placement !== undefined
        ? "预设"
        : autoPlacement !== undefined
          ? "单仓上限"
          : "待填";
  const currencyMismatch = !!(
    x &&
    x.price === undefined &&
    x.displayPrice &&
    patch.price === undefined
  );
  const issues: string[] = [];
  if (!validSettings.success)
    issues.push("设置无效 · " + validSettings.error.issues[0].path.join(" / "));
  if (!p)
    issues.push(
      "检查 " +
        parsed.error?.issues
          .map((i) => labels[i.path[0] as K] || "日期")
          .join("、"),
    );
  if (!fx) issues.push("缺有效汇率");
  if (!values.cat && values.commission === undefined && !p)
    issues.push("请选择收费类目");

  if (values.fba === undefined && !hasFullDims && !hasKg)
    issues.push("补包装规格或手填配送、仓储");
  if (meta.hasPlacement && placement === undefined)
    issues.push("填入库配置费（无则填 0）");
  if (!s.routes.length) issues.push("请添加物流渠道");
  const errors = new Set(issues);
  const calc = (fn: () => number) => {
    const a = attempt(fn);
    if (a.error) errors.add(a.error);
    return a.v;
  };
  if (unresolved.length)
    errors.add("包装信息冲突，暂停测算，请手填" + unresolved.map((k) => specNames[k]).join("、"));
  const active = !unresolved.length && p && p.price > p.discount ? p : undefined;
  if (p && p.price <= p.discount) errors.add("折扣必须小于售价");
  const referral =
    values.commission ??
    (active &&
      calc(() =>
        commission(
          cents(active.price - active.discount + active.shipping),
          active.cat,
          r,
          active.date,
        ),
      ));
  const ship =
    active && active.fba === undefined
      ? attempt(() =>
          delivery(
            active,
            r,
            cents(active.price - active.discount),
            deliveryOpts,
          ),
        )
      : undefined;
  if (ship?.error && !ship.error.startsWith("缺包装")) errors.add(ship.error);
  const storageResult =
    active && active.storage === undefined
      ? attempt(() => storage(active, r, s.days, s.util, calcOpts))
      : undefined;
  if (
    storageResult?.error &&
    !(
      ship?.error?.startsWith("缺包装") &&
      storageResult.error.startsWith("仓储需")
    )
  )
    errors.add(storageResult.error);
  const stock = values.storage ?? storageResult?.v?.cost;
  const vatRate = values.vat ?? s.vat ?? 0;
  const vatCost =
    active && vatRate > 0
      ? (cents(active.price - active.discount + active.shipping) * vatRate) /
        (100 + vatRate)
      : 0;
  const dsfRate = s.dsf ?? 0;
  const fbaAmount = values.fba ?? ship?.v?.total;
  const dsfCost =
    dsfRate > 0 && referral !== undefined && fbaAmount !== undefined
      ? ((referral + fbaAmount) * dsfRate) / 100
      : 0;
  const ad =
    values.adUnit ??
    (active &&
      (cents(active.price - active.discount + active.shipping) * s.ad) / 100);
  const missingRoutes: string[] = [];
  const rows = s.routes.map((c) => {
    const override = values.unitFreight?.[c.id];
    const automatic = attempt(() => freight(c, values, calcOpts));
    const cost =
      typeof override === "number" && override >= 0
        ? {
            v: {
              cost: override,
              basis: "手填含附加",
              by: undefined,
              actualKg: automatic.v?.actualKg,
              dimKg: automatic.v?.dimKg,
              divisor: c.divisor,
              partial: undefined,
            },
            error: undefined,
          }
        : automatic;
    const result =
      active && fx && validSettings.success
        ? attempt(() => quote(active, s, r, c, fx, calcOpts))
        : undefined;
    if (cost.error) missingRoutes.push(c.name);
    else if (result?.error) errors.add(result.error);
    return {
      c,
      q: result?.v,
      f: cost.v,
      automatic: automatic.v,
      freightError: cost.error,
      override,
    };
  });
  if (missingRoutes.length)
    errors.add("待配货代报价或规格（" + missingRoutes.join("、") + "）");
  const sea = rows.find((a) => a.c.kind === "sea"),
    air = rows.find((a) => a.c.kind === "air");
  const first = sea?.q?.cap(sea.c.target),
    second = air?.q?.cap(air.c.target),
    third = air?.q?.cap(s.airLow);
  const conservative =
    first !== undefined && second !== undefined
      ? Math.min(first, second)
      : undefined;
  const cards = [
    [sea?.c.name ?? "海运", sea?.c.target, first],
    [air?.c.name ?? "空运", air?.c.target, second],
    ["空运参考", s.airLow, third],
  ] as const;
  const capText =
    deliveryLabel(values, rule) +
    " · FBA " +
    usd(fbaAmount) +
    "\n" +
    (derivedNote ? "⚠ " + derivedNote + "\n" : "") +
    (!derivedNote && isEstimatedDims ? "估算标准：" + activeTierName + "\n" : "") +
    (partialNote ? "备注：" + partialNote + "\n" : "") +
    (estimatedFields ? estimatedFields + "按商品自身规格估算 · " : "") +
    (meta.hasPlacement
      ? "入库" + placementSource + " " + usd(placement)
      : "VAT " +
        vatRate +
        "% " +
        usd(vatCost) +
        (dsfRate > 0 ? " · DSF " + usd(dsfCost) : "")) +
    "\n" +
    cards
      .map(([name, t, v]) => name + " " + (t ?? "—") + "% " + money(v))
      .join(" · ") +
    "\n保守上限 " +
    money(conservative);
  const dual = (n?: number) =>
    n === undefined ? (
      "—"
    ) : (
      <>
        {money(n)}
        {fx && <small>{usd(n / fx)}</small>}
      </>
    );
  const dollar = (n?: number) =>
    n === undefined ? "—" : fx ? dual(n * fx) : usd(n);
  const isDerivedDim = (k: K) =>
    derivedDims.some((field) => field === k);
  const src = (k: K) =>
    isDerivedDim(k)
      ? "非真实估算"
      : autoSpecs.some((field) => field === k)
        ? "估算"
        : patch[k] !== undefined && !patch.approx?.includes(k)
          ? "手填"
          : x?.source[k]
            ? "自动"
            : values[k] === undefined
              ? ""
              : "假设";
  const field = (k: K, hint?: string) => (
    <Num
      key={k}
      label={labels[k]}
      source={src(k)}
      estimated={isDerivedDim(k)}
      tip={
        isDerivedDim(k)
          ? "该边由毛重按最大体积重小于毛重反推补齐，并非真实尺寸，请手动完善"
          : undefined
      }
      value={values[k]}
      set={(n) => {
        const delta: Partial<Input> = { [k]: n };
        if (patch.approx?.includes(k))
          delta.approx = patch.approx.filter((a) => a !== k);
        edit(delta);
      }}
      hint={hint}
    />
  );
  const breakdown: [string, (row: (typeof rows)[number]) => React.ReactNode][] =
    [
      [
        "计费 / 件",
        (a) => {
          if (!a.f?.basis)
            return attempt(() => freight(a.c, values)).error ?? "—";
          const rate = a.override === undefined ? routeRate(a.c) : "";
          return (
            <>
              {a.f.basis}
              {rate && (
                <small>
                  按 {rate}
                  {a.f.by
                    ? " · " + (a.f.partial ? "暂按" : "") + a.f.by
                    : ""}
                </small>
              )}
              {a.override === undefined &&
                (a.f.dimKg !== undefined || a.f.actualKg !== undefined) && (
                  <small>
                    毛重{" "}
                    {a.f.actualKg !== undefined
                      ? a.f.actualKg.toFixed(3) + " kg"
                      : "缺"}{" "}
                    / 体积重{" "}
                    {a.f.dimKg !== undefined
                      ? a.f.dimKg.toFixed(3) + " kg"
                      : "缺"}
                  </small>
                )}
            </>
          );
        },
      ],
      ["头程", (a) => dual(a.f?.cost)],
      ["佣金", () => dollar(referral)],
      ["FBA 含燃油", () => dollar(fbaAmount)],
      ...(dsfRate > 0
        ? ([["数字服务费", () => dollar(dsfCost)]] as [
            string,
            (row: (typeof rows)[number]) => React.ReactNode,
          ][])
        : []),
      ...(!meta.hasPlacement || vatRate > 0
        ? ([["VAT 税额", () => dollar(vatCost)]] as [
            string,
            (row: (typeof rows)[number]) => React.ReactNode,
          ][])
        : []),
      ...(meta.hasPlacement
        ? ([["入库配置", () => dollar(placement)]] as [
            string,
            (row: (typeof rows)[number]) => React.ReactNode,
          ][])
        : []),
      ["仓储", () => dollar(stock)],
      ["广告", () => dollar(ad)],
      ["券及站外", () => dollar(values.coupon + values.marketing)],
      ["其他平台", () => dollar(values.platform)],
      ["包装 / 备货", () => dual(values.pack + values.prep)],
      ["清关尾程", (a) => (a.c.clearIncluded ? "已含" : dual(values.clear))],
      [
        "关税",
        (a) =>
          a.c.dutyIncluded
            ? "已含"
            : a.q?.dutyCost === undefined
              ? values.duty + "%"
              : dual(a.q.dutyCost),
      ],
      [
        "退货损失",
        (a) => (a.q?.returns === undefined ? "待算" : dual(a.q.returns)),
      ],
      ["其他成本", () => dual(values.other)],
    ];
  const metrics: [string, (q: Quote) => React.ReactNode][] = [
    ["利润", (q) => dual(q.actual?.profit)],
    ["利润率", (q) => percent(q.actual?.margin)],
    ["ROI", (q) => percent(q.actual?.roi)],
    ["采购", () => dual(values.buy)],
    ["头程", (q) => dual(q.ship.cost)],
    ["平台", (q) => dual(q.platform)],
    ...(vatRate > 0
      ? ([["VAT 税额", (q: Quote) => dual(q.tax)]] as [
          string,
          (q: Quote) => React.ReactNode,
        ][])
      : []),
    ["营销", (q) => dual(q.marketing)],
    ["仓储", (q) => dollar(q.stock.cost)],
    ["其他含关税退货", (q) => dual(q.other + q.returns! + q.dutyCost!)],
    ["总成本", (q) => dual(q.actual?.total)],
    ["最低保本售价", (q) => dollar(q.breakEven)],
    ["跨档回亏售价", (q) => lossText(q) || "—"],
    ["广告上限", (q) => dual(q.maxAds)],
    ["平衡 TACOS", (q) => percent((q.maxAds! / q.revenue) * 100)],
  ];
  const table = (data: typeof breakdown) => (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>单件</th>
            {rows.map(({ c }, i) => (
              <th key={i}>{c.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map(([label, fn]) => (
            <tr key={label}>
              <td>{label}</td>
              {rows.map((a, i) => (
                <td key={i}>{fn(a)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const version = ratesLabel();
  function ratesLabel() {
    return (
      (s.rates ? "自定义" : "本地估算") +
      " · " +
      (rule ? (rule.peak ? "旺季 " : "非旺季 ") + rule.from : "配送表未覆盖")
    );
  }
  const copyFees = rows
    .map(
      ({ c, q, f, override }) =>
        c.name +
        " 头程 " +
        money(f?.cost) +
        (f?.basis
          ? "（" +
            (override === undefined && routeRate(c)
              ? f.basis +
                (f.by ? " " + f.by : "") +
                " · 按 " +
                routeRate(c)
              : f.basis) +
            "）"
          : "") +
        " 佣金 " +
        usd(referral) +
        " 配送（" +
        deliveryLabel(values, rule) +
        "） " +
        usd(fbaAmount) +
        (meta.hasPlacement ? " 入库 " + usd(placement) : "") +
        (dsfRate > 0 ? " DSF " + usd(dsfCost) : "") +
        (vatRate > 0 ? " VAT(" + vatRate + "%) " + usd(vatCost) : "") +
        " 仓储 " +
        usd(stock) +
        " 广告 " +
        usd(ad) +
        " 非采购固定及销售相关成本合计 " +
        money(q?.fixed) +
        " 目标 " +
        c.target +
        "% " +
        money(q?.cap(c.target)) +
        (q?.actual
          ? " 采购 " +
            money(values.buy) +
            " 总成本 " +
            money(q.actual.total) +
            " 利润 " +
            money(q.actual.profit) +
            (fx ? " / " + usd(q.actual.profit / fx) : "") +
            " 利润率 " +
            percent(q.actual.margin) +
            " ROI " +
            percent(q.actual.roi)
          : ""),
    )
    .join("\n");
  const detailed = rows
    .map(
      ({ c, q }) =>
        c.name +
        " · " +
        (q
          ? "净收入 " +
            money(q.revenue) +
            " 广告 " +
            money(q.ads * fx!) +
            " 营销合计 " +
            money(q.marketing) +
            " 其他 " +
            money(q.other) +
            " 关税 " +
            (c.dutyIncluded ? "含税" : values.duty + "%") +
            " 退货率 " +
            s.returns +
            "%" +
            (q.actual
              ? " 最低保本售价 " +
                usd(q.breakEven) +
                (q.losses.length ? " 跨档回亏 " + lossText(q) : "") +
                " 广告上限 " +
                money(q.maxAds) +
                " 平衡 TACOS " +
                percent((q.maxAds! / q.revenue) * 100)
              : "")
          : "待补充"),
    )
    .join("\n");
  const summary = [
    x?.title,
    x?.asin,
    "收费类目 · " + (patch.cat ? "手填 " + patch.cat + " · " : "") + basis,
    "毛重 · " + (src("kg") || "缺失"),
    values.approx.length ? "采用商品自身规格估算" : "",
    derivedNote,
    [values.l, values.w, values.h].map((n) => n ?? "—").join("×") +
      " cm / " +
      (values.kg ?? "—") +
      " kg",
    values.date +
      " " +
      version +
      " " +
      values.cat +
      " " +
      usd(values.price) +
      " 汇率 " +
      (fx ?? "—"),
    "折扣 " +
      usd(values.discount) +
      " 折后价 " +
      usd(
        values.price === undefined
          ? undefined
          : cents(values.price - values.discount),
      ) +
      " 买家运费 " +
      usd(values.shipping),
    ...(x?.notes ?? []),
    capText,
    copyFees,
    detailed,
    ...errors,
  ].join("\n");
  function unitInput(row: typeof sea, label: string) {
    if (!row) return <small>{label}未配置</small>;
    const rate = routeRate(row.c);
    const tip =
      row.override !== undefined
        ? row.c.name + " · 单件手填 " + money(row.override)
        : row.automatic && rate
          ? row.c.name +
            " · " +
            row.automatic.basis +
            (row.automatic.by ? "（按" + row.automatic.by + "）" : "") +
            (row.automatic.dimKg !== undefined &&
            row.automatic.actualKg !== undefined
              ? " [毛重 " +
                row.automatic.actualKg.toFixed(3) +
                " / 体积重 " +
                row.automatic.dimKg.toFixed(3) +
                " kg]"
              : "") +
            " × " +
            rate +
            " = " +
            money(row.automatic.cost)
          : rate
            ? row.c.name + " · 按 " + rate
            : "待配渠道报价";
    return (
      <Num
        label={label}
        value={row.override}
        source={row.override !== undefined ? "手填" : rate || "待填"}
        tip={tip}
        hint={row.automatic ? money(row.automatic.cost) : "待填"}
        set={(cost) => {
          const map = { ...values.unitFreight };
          if (cost === undefined) delete map[row.c.id];
          else map[row.c.id] = cost;
          edit({ unitFreight: map });
        }}
      />
    );
  }
  const seaLabel =
    market === "US"
      ? "海运"
      : sea?.c.name.includes("卡航") || !sea
        ? "卡航"
        : "海运";
  const quickInputs = (
    <div className="grid trio">
      {field(
        "buy",
        conservative === undefined
          ? "选填"
          : conservative < 0
            ? "目标不可达"
            : "≤ " + money(conservative),
      )}
      {unitInput(sea, seaLabel + " ¥/件")}
      {unitInput(air, "空运 ¥/件")}
    </div>
  );
  const weightSummary = (() => {
    const pair = [
      { label: seaLabel, row: sea },
      { label: "空运", row: air },
    ].filter((item): item is { label: string; row: NonNullable<typeof sea> } =>
      Boolean(item.row),
    );
    const hasDims = !!(
      values.l &&
      values.w &&
      values.h &&
      Math.min(values.l, values.w, values.h) > 0
    );
    if (!hasDims && !hasKg) return null;
    const sharedDivisor =
      pair.length > 0 &&
      pair.every(
        (x) =>
          !x.row.c.carton &&
          x.row.c.method !== "fixed" &&
          x.row.c.method !== "cube" &&
          x.row.c.divisor === pair[0].row.c.divisor,
      )
        ? pair[0].row.c.divisor
        : undefined;
    const displayDivisor = sharedDivisor ?? deriveDivisor;
    const dimKg = hasDims
      ? (values.l! * values.w! * values.h!) / displayDivisor
      : undefined;
    const actualKg = values.kg;
    const activeRows = pair.filter((x) => x.row.override === undefined);
    const bases = [
      ...new Set(activeRows.map((x) => x.row.f?.by).filter(Boolean)),
    ];
    const isPartial = activeRows.some((x) => x.row.f?.partial);
    const freightBasis =
      sharedDivisor && activeRows.length === pair.length && bases.length === 1
        ? `头程${isPartial ? "暂按" : "按"}${bases[0]}${isPartial ? "估算" : "计费"}`
        : activeRows.length === 0 && pair.length > 0
          ? "头程已手填"
          : pair
              .map((x) =>
                x.row.override !== undefined
                  ? `${x.label}手填`
                  : x.row.f?.by
                    ? `${x.label}${x.row.f.partial ? "暂按" : "按"}${x.row.f.by}`
                    : "",
              )
              .filter(Boolean)
              .join(" · ");
    const fbaDivisor = rule ? rule.divisor : market === "US" ? 139 : 5000;
    const fbaDimKg =
      ship?.v?.dimKg ??
      (hasDims
        ? rule?.scheme === "eu" || market !== "US"
          ? (values.l! * values.w! * values.h!) / fbaDivisor
          : (((values.l! / 2.54) * (values.w! / 2.54) * (values.h! / 2.54)) /
              fbaDivisor) *
            0.45359237
        : undefined);
    const fbaBasis =
      values.fba !== undefined
        ? "FBA已手填"
        : ship?.v?.chargeBy
          ? `FBA${ship.v.partial ? "暂按" : "按"}${ship.v.chargeBy}`
          : "";
    return (
      <div className="weightMeta">
        <div className="weightRow">
          <span>
            {dimKg !== undefined ? (
              <>
                {derivedDims.length > 0 ? "估算体积重 " : "体积重 "}
                <b>{dimKg.toFixed(3)} kg</b>（/{displayDivisor}
                {derivedDims.length > 0 ? " · 非真实" : ""}）
              </>
            ) : (
              "缺尺寸（未算体积重）"
            )}
            {actualKg ? ` · 毛重 ${actualKg.toFixed(3)} kg` : " · 缺毛重"}
          </span>
          {freightBasis && <b>{freightBasis}</b>}
        </div>
        {fbaDimKg !== undefined && (
          <div className="weightRow">
            <span>
              FBA 体积重 <b>{fbaDimKg.toFixed(3)} kg</b>（/{fbaDivisor}
              {derivedDims.length > 0 ? " · 非真实" : ""}）
            </span>
            {fbaBasis && <b>{fbaBasis}</b>}
          </div>
        )}
      </div>
    );
  })();
  const catPicker = (
    <label>
      收费类目{" "}
      <small className="source">
        {patch.cat ? "手填" : catAuto ? "自动" : "待选"}
      </small>
      <select
        value={values.cat}
        onChange={(e) =>
          edit({
            cat: e.target.value || undefined,
          })
        }
      >
        <option value="">
          {catAuto ? "恢复自动 · " + catAuto : "选择类目"}
        </option>
        {Object.keys(ref?.cats ?? {}).map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
    </label>
  );
  const proof = x && (
    <details
      className={
        "classification" + (match.conflict && !patch.cat ? " mismatch" : "")
      }
    >
      <summary>
        识别依据
        <small>
          {basis}
          {patch.cat
            ? " · 已手选" + patch.cat
            : match.conflict
              ? " · 请选收费类目"
              : ""}
        </small>
      </summary>
      <div>
        <p>
          <b>
            {x.source.category?.startsWith("JSON-LD")
              ? "结构化分类"
              : "页面导航"}
          </b>{" "}
          · {match.nav || "未匹配"}
          <br />
          {x.category || "未提供"}
        </p>
        <p>
          <b>BSR 排名分类</b> · {match.ranked.join("、") || "未匹配"}
          <br />
          {x.bsr?.join(" / ") || "未提供"}
        </p>
        <p>前台分类用于估算。可手选收费类目，点击 FBA 行可另选配送费表。</p>
      </div>
    </details>
  );
  const changeGrams = (n?: number) => {
    const delta: Partial<Input> = {
      kg: n === undefined ? undefined : n / 1000,
    };
    if (patch.approx?.includes("kg"))
      delta.approx = patch.approx.filter((a) => a !== "kg");
    edit(delta);
  };
  const gramField = (
    <label title="单件销售包装毛重，单位克。清空恢复自动值。">
      毛重 g<small className="source">{src("kg") || "待填"}</small>
      <input
        aria-label="包装毛重（克）"
        type="number"
        min="0"
        step="any"
        onWheel={(e) => e.currentTarget.blur()}
        value={
          src("kg") !== "手填" || patch.kg === undefined
            ? ""
            : +(patch.kg * 1000).toPrecision(14)
        }
        placeholder={
          values.kg ? String(+(values.kg * 1000).toFixed(3)) : "待填"
        }
        onChange={(e) =>
          changeGrams(
            e.target.value === "" ? undefined : e.target.valueAsNumber,
          )
        }
      />
    </label>
  );
  const hasManualPack =
    (["l", "w", "h", "kg"] as const).some(
      (k) => patch[k] !== undefined && !patch.approx?.includes(k),
    ) || patch.estTier !== undefined;
  const canRestorePack = !!x && (hasManualPack || available.length > 0);
  const restorePack = canRestorePack && (
    <button
      type="button"
      title={
        available.length > 0
          ? "恢复按页面/商品自身规格估算：" +
            available.map((k) => specNames[k]).join("、")
          : "清除自定义尺寸、毛重与档位，恢复页面识别/默认估算"
      }
      onClick={() => {
        const nextItemEstimate =
          available.length > 0 || patch.itemEstimate === false
            ? autoEstimateEnabled(s)
              ? undefined
              : true
            : patch.itemEstimate;
        edit({
          l: undefined,
          w: undefined,
          h: undefined,
          kg: undefined,
          estTier: undefined,
          approx: [],
          itemEstimate: nextItemEstimate,
        });
      }}
    >
      恢复估算
    </button>
  );
  const tierBar = isEstimatedDims && tierOptions.length > 0 && (
    <div className="tierBar" role="group" aria-label="估算尺寸标准">
      <span className="tierTitle">
        {derivedDims.length > 0 ? "估算标准" : "估算档位"}
      </span>
      {tierOptions.every((o) => o.disabled) ? (
        <span className="tierOver">已超标准上限 · 按大件计费</span>
      ) : (
        <div className="tierBtns">
          {tierOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={activeEstTier === opt.id ? "active" : undefined}
              aria-pressed={activeEstTier === opt.id}
              disabled={opt.disabled}
              title={
                opt.disabled
                  ? opt.reason
                  : `${opt.label}（${opt.sublabel} · ≤${opt.limitText}）`
              }
              onClick={() => edit({ estTier: opt.id })}
            >
              <span>{opt.label}</span>
              <small>{opt.sublabel}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const stopEstimate = (
    <button
      type="button"
      onClick={() => {
        const delta: Partial<Input> = { approx: [], itemEstimate: false };
        for (const k of ["l", "w", "h", "kg"] as const)
          if (patch.approx?.includes(k)) delta[k] = undefined;
        edit(delta);
      }}
    >
      取消估算
    </button>
  );
  const seasons = seasonalFees(active, r, values.date, deliveryOpts);
  const deliveryInfo = (
    <DeliveryInfo
      market={market}
      p={values}
      seasons={seasons}
      resetDate={patch.date ? () => edit({ date: undefined }) : undefined}
      rule={rule}
      dispatch={ship?.v}
      previewFee={(price) =>
        active
          ? attempt(() => delivery(active, r, price, deliveryOpts).total).v
          : undefined
      }
      sea={sea}
      air={air}
      derivedDims={derivedDims}
      estTierLabel={isEstimatedDims ? (activeTierOpt?.label ?? "大件") : undefined}
      onChange={edit}
    />
  );
  const needsPack =
    !hasFullDims &&
    !hasKg &&
    (values.fba === undefined ||
      (meta.hasPlacement && placement === undefined) ||
      (!values.storage && values.storage !== 0 && s.days > 0) ||
      !sea?.f ||
      !air?.f);
  if (floating && !more) {
    const missing = [...errors].filter(
      (e) =>
        !e.startsWith("待配货代") &&
        !(needsPack && /^(补包装规格|填入库配置费|缺单件入库配置费)/.test(e)),
    );
    if (needsPack && missingSpecs.length) {
      missing.unshift(
        "还缺包装" +
          missingSpecs.map((k) => specNames[k]).join("、") +
          "，补齐后自动重算",
      );
    } else if (!partialMode) {
      for (const row of [sea, air]) {
        if (row && !row.f)
          missing.push(
            row.c.name +
              " · " +
              (row.freightError ?? "请设货代报价或填单件运费"),
          );
      }
    }
    return (
      <section className="quick">
        <div className="miniProduct">
          {x?.image && (
            <img referrerPolicy="no-referrer" src={x.image} alt="" />
          )}
          <div>
            <div className="line">
              <Copy text={x?.asin ?? ""}>{x?.asin ?? "手动测算"} ⧉</Copy>
              <small className={isEstimatedDims ? "dimEstimated" : undefined}>
                {[values.l, values.w, values.h]
                  .map((n) => (n ? +n.toFixed(2) : "—"))
                  .join("×")}{" "}
                cm
                {isEstimatedDims
                  ? `（估算 · ${activeTierOpt?.label ?? "大件"}）`
                  : ""}
              </small>
            </div>
            <div className="sub" title={x?.title}>
              {x?.variant || x?.title || "等待商品"}
            </div>
          </div>
        </div>
        {currencyMismatch && (
          <p className="alert">
            页面显示价为 {x!.displayPrice}，与{meta.label}币种（{meta.currency}
            ）不一致，已留空售价。请手填 {meta.currency} 售价或切换页面币种。
          </p>
        )}
        {x?.notes
          .filter((note) => /变体切换|重量单位/.test(note))
          .map((note) => (
            <p key={note} className="alert">
              {note}
            </p>
          ))}
        <div className="grid quickrow">
          {field("price")}
          {catPicker}
          {gramField}
        </div>
        {src("kg") === "手填" && (
          <div className="weightReset">
            <small>
              {sp.kg
                ? "页面毛重 " + +(sp.kg * 1000).toFixed(3) + " g"
                : sp.itemKg
                  ? "自身重量 " + +(sp.itemKg * 1000).toFixed(3) + " g"
                  : "页面未提供毛重"}
            </small>
            <button onClick={() => changeGrams()}>清除手填</button>
          </div>
        )}
        {proof}
        <div className="packHelp">
          <div className="line">
            <small>销售包装 · 可自定义尺寸重量</small>
            {restorePack}
          </div>
          <div className="grid trioDims">
            {field("l")}
            {field("w")}
            {field("h")}
          </div>
          {weightSummary}
          {tierBar}
        </div>
        {derivedNote && <p className="alert derivedAlert">⚠ {derivedNote}</p>}
        {!!values.approx.length && (
          <p className="alert">
            {estimatedFields}按商品自身规格估算，请复核。{stopEstimate}
          </p>
        )}
        {partialNote && <p className="alert">{partialNote}</p>}
        {deliveryInfo}
        <div className="line capline">
          <b>采购上限</b>
          <Copy text={capText}>保守 {money(conservative)} ⧉</Copy>
        </div>
        <div className="cards">
          {cards.map(([name, t, v], i) => (
            <div key={i} className={i === 0 ? "sea" : i === 1 ? "air" : ""}>
              <span>
                {i === 0 ? seaLabel : i === 1 ? "空运" : "空运参考"} {t ?? "—"}%
              </span>
              <b className={v !== undefined && v < 0 ? "neg" : ""}>
                {money(v)}
              </b>
            </div>
          ))}
        </div>
        {cards.some((a) => a[2] !== undefined && a[2] < 0) && (
          <p className="neg">负数表示免费采购也达不到目标。</p>
        )}
        {quickInputs}
        {values.buy !== undefined && (
          <div className="profits">
            {[sea, air].map((a, i) => (
              <div
                key={i}
                className={a?.q?.actual && a.q.actual.profit < 0 ? "neg" : ""}
              >
                <span>{i ? "空运" : seaLabel}利润</span>
                <b>{money(a?.q?.actual?.profit)}</b>
                <span>
                  {a?.q?.actual && fx ? usd(a.q.actual.profit / fx) : "—"}
                </span>
                <span>{percent(a?.q?.actual?.margin)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="fees">
          佣金 {usd(referral)} · 仓储 {usd(stock)}（
          {values.storage !== undefined
            ? "手填"
            : storageResult?.v?.partial === "缺尺寸"
              ? "缺尺寸暂按 0"
              : s.days + " 天"}
          ）
          {!meta.hasPlacement && vatRate > 0 ? " · VAT " + usd(vatCost) : ""}
          {dsfRate > 0 ? " · DSF " + usd(dsfCost) : ""}
        </p>
        {meta.hasPlacement ? (
          <>
            <div className="line flags">
              <label>
                入库{placementSource === "单仓上限" ? "预估" : placementSource}{" "}
                <button
                  type="button"
                  className="help"
                  aria-label="什么是入库配置费"
                  onClick={() => explain(!help)}
                >
                  ?
                </button>{" "}
                <input
                  aria-label="入库配置费 美元每件"
                  type="number"
                  step="any"
                  min="0"
                  value={patch.placement ?? ""}
                  placeholder={usd(placement)}
                  onChange={(e) =>
                    edit({
                      placement:
                        e.target.value === ""
                          ? undefined
                          : e.target.valueAsNumber,
                    })
                  }
                />
              </label>
              <small>
                广告{" "}
                {values.adUnit === undefined ? s.ad + "%" : usd(values.adUnit)}{" "}
                · 退货 {s.returns}%
              </small>
            </div>
            {help && (
              <p className="alert">
                亚马逊把货调拨到不同仓库时可能收取的费用，与头程、配送费分开。标准尺寸按单仓区间上限预估。按发货计划填美元/件，免收填
                0，清空恢复预估或预设。
              </p>
            )}
          </>
        ) : (
          <div className="line flags">
            <label>
              VAT %{" "}
              <input
                aria-label="VAT 税率 百分比"
                type="number"
                step="any"
                min="0"
                max="50"
                value={patch.vat ?? ""}
                placeholder={String(s.vat ?? meta.defaultVat)}
                onChange={(e) =>
                  edit({
                    vat:
                      e.target.value === ""
                        ? undefined
                        : e.target.valueAsNumber,
                  })
                }
              />
            </label>
            <small>
              {dsfRate > 0 ? "DSF " + dsfRate + "% · " : ""}
              {market === "DE" ? (s.cep ? "CEP · " : "DE单仓 · ") : ""}
              广告{" "}
              {values.adUnit === undefined ? s.ad + "%" : usd(values.adUnit)} ·
              退货 {s.returns}%
            </small>
          </div>
        )}

        {retry}
        {fail && <p className="alert">修改未保存，请检查输入。</p>}
        {missing.length > 0 && (
          <p className="alert">
            {missing.join(" · ")}
            {!needsPack && ((sea && !sea.f) || (air && !air.f)) && (
              <button onClick={settings}>检查运价</button>
            )}
          </p>
        )}
        <div className="line footerline">
          <Copy text={summary}>复制结果</Copy>
          <button onClick={() => expand(true)}>包装、费用与明细 ›</button>
        </div>
      </section>
    );
  }
  return (
    <>
      {floating && (
        <button className="return" onClick={() => expand(false)}>
          ‹ 返回精简浮窗
        </button>
      )}
      <section>
        <div className="product">
          {x?.image && (
            <img alt="" referrerPolicy="no-referrer" src={x.image} />
          )}
          <div>
            <strong>
              {x
                ? x.title || "当前变体 · 标题待确认"
                : "手动测算 · " + meta.label}
            </strong>
            {x ? (
              <div className="line">
                <Copy text={x.asin}>{x.asin} ⧉</Copy>
                <small>
                  {x.variant || x.fulfillment || market + " · " + meta.currency}
                </small>
              </div>
            ) : (
              <p>在商品页点击扩展图标授权。临时测算不保存商品输入。</p>
            )}
          </div>
        </div>
        {currencyMismatch && (
          <p className="alert">
            页面显示价为 {x!.displayPrice}，与{meta.label}币种（{meta.currency}
            ）不一致，已留空售价。请手填 {meta.currency} 售价或切换页面币种。
          </p>
        )}
        <div className="grid main">
          {field("price")}
          {catPicker}
        </div>
        <div className="spec line">
          <small>销售包装 · 尺寸与毛重</small>
          {restorePack}
        </div>
        <div className="grid four">
          {field("l")}
          {field("w")}
          {field("h")}
          {field("kg")}
        </div>
        {weightSummary}
        {tierBar}
        {derivedNote && <p className="alert derivedAlert">⚠ {derivedNote}</p>}
        {!!values.approx.length && (
          <p className="alert">
            {estimatedFields}按商品自身规格估算，请复核。{stopEstimate}
          </p>
        )}
        {partialNote && <p className="alert">{partialNote}</p>}
        {deliveryInfo}
        {proof}
        {x?.notes.map((t) => (
          <p key={t}>{t}</p>
        ))}
      </section>
      <section className="hero">
        <div className="line">
          <b>最高采购价</b>
          <Copy text={capText}>复制上限</Copy>
        </div>
        <div className="cards">
          {cards.map(([name, t, v], i) => (
            <div className={i === 0 ? "sea" : i === 1 ? "air" : ""} key={i}>
              <span>
                {name} {t ?? "—"}%
              </span>
              <b className={v !== undefined && v < 0 ? "neg" : ""}>
                {money(v)}
              </b>
              <small>{v !== undefined && fx ? usd(v / fx) : "待补充"}</small>
            </div>
          ))}
        </div>
        <div className="line">
          <b>保守上限　{money(conservative)}</b>
          <small>两项目标取低</small>
        </div>
        {cards.some((a) => a[2] !== undefined && a[2] < 0) && (
          <p className="alert">
            负值表示当前售价及成本条件下，即使免费采购也无法达到目标利润率。
          </p>
        )}
        <p>
          {version} · {s.days} 天仓储 · 广告{" "}
          {values.adUnit === undefined ? s.ad + "%" : usd(values.adUnit)} · 退货{" "}
          {s.returns}%
        </p>
        <p>
          未启用的成本不计入。0 值均需复核，尤其是广告、退货、关税与包装。
          {s.routes.some((c) => c.carton || c.method === "fixed")
            ? "装箱与手填头程按商品独立。"
            : ""}
        </p>
      </section>
      {retry}
      {fail && (
        <p className="alert">参数无效或本地记录读写失败，修改未保存。</p>
      )}
      {(!rule || !ref) && (
        <p className="alert">日期超出费率有效期，请更新费表或覆盖相应费用。</p>
      )}
      {errors.size > 0 && (
        <section className="alert">
          {[...errors].join(" · ")}{" "}
          <button onClick={settings}>设置报价与预设</button>
        </section>
      )}
      <section>
        {quickInputs}
        <div className="grid">
          {meta.hasPlacement
            ? field(
                "placement",
                placement === undefined
                  ? "无则填 0"
                  : placementSource + " " + usd(placement),
              )
            : field("vat", "默认 " + (s.vat ?? meta.defaultVat) + "%")}
        </div>
        {values.buy !== undefined && (
          <>
            {table(
              metrics.map(([k, fn]) => [
                k,
                (a) => (a.q?.actual ? fn(a.q) : "—"),
              ]),
            )}
            <p>
              利润率 = 贡献利润 / 净收入。ROI = 贡献利润 /
              总成本。负广告上限表示停投仍亏损。盈亏售价按当前覆盖项为固定值估计。
            </p>
          </>
        )}
      </section>
      <Group title="商品与费用修正" note="按子 ASIN 保存">
        <div className="grid">
          <label>
            预计销售日 ·{" "}
            {market === "US"
              ? "美国西部"
              : market === "DE"
                ? "德国柏林"
                : "英国伦敦"}
            <input
              type="date"
              value={values.date}
              onChange={(e) => edit({ date: e.target.value || undefined })}
            />
          </label>
          <label>
            配送类别
            <select
              value={values.type}
              onChange={(e) =>
                edit({
                  type:
                    e.target.value === "auto"
                      ? undefined
                      : (e.target.value as Input["type"]),
                })
              }
            >
              <option value="auto">自动匹配</option>
              <option value="normal">普通</option>
              <option value="clothes">服装</option>
              <option value="danger">危险品</option>
            </select>
          </label>
          {field("commission", "按费表")}
          {field("fba", "按费表")}
          {field("storage", "按费表")}
          {field("adUnit", "按 TACOS")}
          {(
            [
              "shipping",
              "discount",
              "coupon",
              "marketing",
              "pack",
              "prep",
              "clear",
              "duty",
              "platform",
              "other",
            ] as K[]
          ).map((k) => field(k))}
        </div>
        <p>
          {meta.hasPlacement
            ? "售价不含销售税。"
            : "售价含 VAT（默认按设置扣税，可按单品覆写；无入库配置费）。"}
          促销减价只填未扣部分，券服务费单列。广告按件覆盖
          TACOS，含税或含清关渠道跳过对应费用。采购价已含费用勿再填。手填金额跨销售日期保持不变。
        </p>
        <button onClick={() => edit({}, true)}>清空本商品修正</button>
      </Group>
      <Group
        title="渠道成本对照"
        open
        note={
          "人民币 / " +
          (market === "US" ? "美元" : market === "DE" ? "欧元" : "英镑")
        }
      >
        {table(breakdown)}
        <p>
          含采购价的关税、报损在填写实际采购价后显示确切金额，反推始终联算。
        </p>
        <Copy text={copyFees + "\n" + detailed}>复制费用明细</Copy>
      </Group>
      <Group title="目标利润率与采购上限" note={s.levels.length + " 档"}>
        {table(s.levels.map((v) => [v + "%", (a) => dual(a.q?.cap(v))]))}
        <p>负数代表目标不可达到。</p>
      </Group>
      <Group title="费率来源与季节对照" note={values.date}>
        <p>
          当前来源 ·{" "}
          {s.rates ? "用户导入，未经核实" : "内置费表，按本地规则估算"}
        </p>
        <p>
          配送 · {values.fba !== undefined ? "用户覆盖（已含燃油）" : version}{" "}
          {ship?.v &&
            ship.v.name +
              " " +
              (ship.v.unit === "g"
                ? (ship.v.g ?? 0) >= 1000
                  ? +((ship.v.g ?? 0) / 1000).toFixed(3) + " kg"
                  : Math.round(ship.v.g ?? 0) + " g"
                : ship.v.lb.toFixed(4) + " lb") +
              " · " +
              weightBand(ship.v).label +
              " · " +
              deliveryLabel(values, rule) +
              " " +
              usd(ship.v.fee) +
              " + 燃油 " +
              usd(ship.v.fuel) +
              " / " +
              (at(r.fuel, values.date)?.from ?? "未生效")}
        </p>
        <p>
          佣金 ·{" "}
          {values.commission !== undefined
            ? "用户覆盖"
            : (ref?.from ?? "无版本") + " " + values.cat}
          　仓储 ·{" "}
          {values.storage !== undefined
            ? "用户覆盖"
            : (storageResult?.v?.versions.join(" / ") ?? "待补充")}
        </p>
        <p>
          {meta.hasPlacement ? (
            <>
              入库配置 · {placementSource} {usd(placement)}{" "}
              {placementSource === "单仓上限" &&
                at(r.placement, values.date)?.from}
            </>
          ) : (
            <>
              税费 · VAT {vatRate}%（{usd(vatCost)}）
              {dsfRate > 0 ? " · DSF " + dsfRate + "%（" + usd(dsfCost) + "）" : ""}
              {market === "DE"
                ? s.cep
                  ? " · 中欧计划 CEP"
                  : " · DE 单仓"
                : ""}
              {" · 无入库配置费"}
            </>
          )}
          　头程 · 渠道规则和用户报价。营销、退货、其他费用 · 手填或默认假设。
        </p>
        <SeasonList
          rows={seasons}
          manual={values.fba !== undefined}
          market={market}
        />
        <p>各期含适用的燃油附加费。完整来源及复核日期见设置。</p>
        {x && (
          <>
            <p>
              {x.category || "页面类目缺失"} · {x.fulfillment || "履约未知"}
            </p>
            <p>
              自身规格 ·{" "}
              {sp.iteml
                ? [sp.iteml, sp.itemw, sp.itemh].join(" × ") + " cm"
                : "—"}{" "}
              / {sp.itemKg ?? "—"} kg
            </p>
            {Object.entries(x.source).map(([k, v]) => (
              <p key={k}>
                {k} · 自动 · {v}
              </p>
            ))}
          </>
        )}
      </Group>
      <div className="buttons">
        <Copy text={summary}>复制完整结果</Copy>
        <a
          href={
            "https://sellercentral.amazon." +
            (market === "US" ? "com" : market === "DE" ? "de" : "co.uk") +
            "/revcalpublic"
          }
          target="_blank"
          rel="noreferrer"
        >
          官方收入计算器 ↗
        </a>
      </div>
    </>
  );
}
