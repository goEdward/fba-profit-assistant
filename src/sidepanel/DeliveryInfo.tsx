import { SeasonList, type Seasons } from "./Seasons";
import { useState } from "react";
import {
  cents,
  delivery,
  deliveryKind,
  feeBand,
  weightBand,
} from "../calculations/fees";
import type { Quote } from "../calculations/profit";
import type { Input } from "../storage/model";
import { MARKETS, type Market, type Rates } from "../rates";
type Draft = Omit<Input, "price"> & { price?: number };
type Rule = Rates["delivery"][number];
const names = { normal: "普通", clothes: "服装", danger: "危险品" };
const yuan = (v?: number) =>
  v === undefined ? "—" : (v < 0 ? "−" : "") + "¥" + Math.abs(v).toFixed(2);
export function deliveryLabel(p: Draft, rule?: Rule) {
  if (p.fba !== undefined) return "手填含燃油";
  if (p.type === "auto" && !p.cat) return "待选收费类目或配送费表";
  const kind =
    rule?.scheme === "eu" &&
    p.type === "auto" &&
    p.cat !== "服装配饰" &&
    rule.selectedCats.includes(p.cat)
      ? "特定品类"
      : names[deliveryKind(p)];
  const price = cents((p.price ?? 0) - p.discount);
  if (!rule || !(price > 0)) return kind + " · 待核价";
  try {
    const band = feeBand(p, rule, price);
    return (
      kind +
      " · " +
      (band.excluded
        ? "低价不适用"
        : band.low
          ? "低价"
          : band.column === 2
            ? "高价"
            : "常规") +
      " · " +
      (rule.peak ? "旺季" : "非旺季")
    );
  } catch {
    return kind + " · 待选类目";
  }
}
type Row = { c: { target: number }; q?: Quote };
type Props = {
  market?: Market;
  p: Draft;
  seasons: Seasons;
  resetDate?: () => void;
  rule?: Rule;
  dispatch?: ReturnType<typeof delivery>;
  previewFee: (price: number) => number | undefined;
  sea?: Row;
  air?: Row;
  derivedDims?: ("l" | "w" | "h")[];
  estTierLabel?: string;
  onChange: (v: Partial<Input>) => void;
};
export function DeliveryInfo({
  market = "US",
  p,
  seasons,
  resetDate,
  rule,
  dispatch: d,
  previewFee,
  sea,
  air,
  derivedDims = [],
  estTierLabel,
  onChange,
}: Props) {
  const meta = MARKETS[market];
  const sym = meta.symbol;
  const cur = (v?: number) => (v === undefined ? "—" : sym + v.toFixed(2));
  const [open, toggle] = useState(false);
  const price = cents((p.price ?? 0) - p.discount);
  const manual = p.fba !== undefined;
  const kind = deliveryKind(p);
  const eu = rule?.scheme === "eu" ? rule : undefined;
  const us = rule && rule.scheme !== "eu" ? rule : undefined;
  const euLowLimit = eu
    ? eu.lowRestrictedCats.includes(p.cat)
      ? eu.lowRestrictedMax
      : eu.lowMax
    : undefined;
  const threshold = us?.prices[0];
  const next = us?.prices[1];
  const edge =
    threshold && next && price > (threshold + next) / 2 ? next : threshold;
  const compare =
    eu && euLowLimit && d && !manual
      ? [euLowLimit, cents(euLowLimit + 0.01)]
      : edge && edge > 0.01 && us && d && !manual
        ? [
            edge === threshold ? cents(edge - 0.01) : edge,
            edge === threshold ? edge : cents(edge + 0.01),
          ]
        : [];
  function scenario(row: Row | undefined, value: number) {
    try {
      return row?.q?.atItemPrice(value, row.c.target);
    } catch {
      return;
    }
  }
  return (
    <div className="dispatch">
      <button
        type="button"
        className="dispatchToggle"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <span>
          <b>FBA {cur(p.fba ?? d?.total)}</b> {deliveryLabel(p, rule)}
          {!manual && p.type !== "auto" ? " · 指定" : ""}
        </span>
        <span>
          {d?.name}
          {d?.partial
            ? " · 暂按" + (d.chargeBy ?? "毛重")
            : d?.chargeBy
              ? " · " + d.chargeBy
              : ""}
          {estTierLabel && !manual
            ? `（估算 · ${estTierLabel}）`
            : derivedDims.length > 0 && !manual
              ? "（尺寸估算）"
              : ""}{" "}
          {open ? "▴" : "▾"}
        </span>
      </button>
      <SeasonList rows={seasons} manual={manual} compact market={market} />
      {resetDate && (
        <div className="dateOverride">
          指定销售日 {p.date}{" "}
          <button type="button" onClick={resetDate}>
            恢复今天
          </button>
        </div>
      )}
      {d?.nearLb !== undefined && (
        <p className="edgeNote">
          计费重 {d.lb.toFixed(4)} lb 接近 {d.nearLb} lb 分界，请核对包装。
        </p>
      )}
      {open && (
        <div className="dispatchBody">
          <div className="line">
            <small>
              {meta.dateLabel} {p.date} · {resetDate ? "指定" : "自动"}
            </small>
          </div>
          <div className="grid">
            <label>
              配送费表
              <select
                aria-label="配送费表"
                value={p.type}
                onChange={(e) =>
                  onChange({
                    type:
                      e.target.value === "auto"
                        ? undefined
                        : (e.target.value as Input["type"]),
                  })
                }
              >
                <option value="auto">
                  自动 ·{" "}
                  {p.cat
                    ? eu && p.cat !== "服装配饰" && eu.selectedCats.includes(p.cat)
                      ? "特定品类"
                      : names[deliveryKind({ ...p, type: "auto" })]
                    : "待选类目"}
                </option>
                <option value="normal">普通</option>
                <option value="clothes">服装</option>
                <option value="danger">危险品</option>
              </select>
            </label>
            <label>
              手填含燃油 {sym}
              <input
                type="number"
                min="0"
                step="0.01"
                value={p.fba ?? ""}
                placeholder={cur(d?.total)}
                onChange={(e) =>
                  onChange({
                    fba:
                      e.target.value === ""
                        ? undefined
                        : e.target.valueAsNumber,
                  })
                }
              />
            </label>
          </div>
          <SeasonList rows={seasons} manual={manual} market={market} />
          {manual ? (
            <p>已固定单件配送费。清空金额后恢复自动计费。</p>
          ) : (
            <>
              {us && price > 0 && (
                <p>
                  折后商品价 {cur(price)} ·{" "}
                  {price < us.prices[0]
                    ? "低于 $" + us.prices[0]
                    : price <= us.prices[1]
                      ? "$" + us.prices.join("–$")
                      : "超过 $" + us.prices[1]}{" "}
                  · 费表 {us.from}
                </p>
              )}
              {eu && euLowLimit && price > 0 && (
                <p>
                  折后商品价 {cur(price)} ·{" "}
                  {price <= euLowLimit
                    ? "≤ " + sym + euLowLimit + "（低价档）"
                    : "超过 " + sym + euLowLimit}{" "}
                  · 费表 {eu.from}
                </p>
              )}
              {d?.excluded && (
                <p>
                  {eu
                    ? "该类目低价门槛更低（≤ " +
                      sym +
                      eu.lowRestrictedMax +
                      "），按常规费率计算。"
                    : "该类目不适用低价费率，按中间价档计算。"}
                </p>
              )}
              {p.discount > 0 && (
                <p>按折后价判断价档，复杂促销请核实实际费率。</p>
              )}
              {d && (
                <p>
                  {d.unit === "g" ? (
                    <>
                      {d.name} · {d.partial ? "暂按" : "按"}
                      {d.chargeBy ?? "毛重"}计费 · 计费重{" "}
                      {(d.g ?? 0) >= 1000
                        ? +((d.g ?? 0) / 1000).toFixed(3) + " kg"
                        : Math.round(d.g ?? 0) + " g"}
                      {market === "DE" &&
                        (d.cepApplied
                          ? " · 已享 CEP −€0.26"
                          : " · DE 单仓")}
                      <br />
                      毛重{" "}
                      {d.unitKg !== undefined
                        ? d.unitKg >= 1
                          ? +d.unitKg.toFixed(3) + " kg"
                          : Math.round(d.unitKg * 1000) + " g"
                        : "缺"}
                      {" · 体积重 "}
                      {d.dimKg !== undefined
                        ? (d.dimKg >= 1
                            ? +d.dimKg.toFixed(3) + " kg"
                            : Math.round(d.dimKg * 1000) + " g") +
                          `（/${d.divisor ?? 5000}）`
                        : "缺"}
                    </>
                  ) : (
                    <>
                      {d.name} · {d.partial ? "暂按" : "按"}
                      {d.chargeBy ?? "毛重"}计费 · {+(d.lb * 16).toFixed(4)}{" "}
                      oz（{+d.lb.toFixed(5)} lb）
                      <br />
                      毛重{" "}
                      {d.unitLb !== undefined
                        ? `${+d.unitLb.toFixed(3)} lb（${Math.round((d.unitKg ?? 0) * 1000)} g）`
                        : "缺"}
                      {" · 体积重 "}
                      {d.dimLb !== undefined
                        ? `${+d.dimLb.toFixed(3)} lb（${Math.round((d.dimKg ?? 0) * 1000)} g，/${d.divisor ?? 139}）`
                        : "缺"}
                    </>
                  )}
                  {d.partial === "缺尺寸" && (
                    <>
                      <br />
                      注：缺包装尺寸，暂按毛重保守估算，未判体积重与超规。
                    </>
                  )}
                  {d.partial === "缺毛重" && (
                    <>
                      <br />
                      注：缺包装毛重，暂按体积重估算，若实重更重会增加费用。
                    </>
                  )}
                  {(derivedDims.length > 0 || estTierLabel) && (
                    <>
                      <br />
                      注：
                      {derivedDims.length > 0
                        ? `包装尺寸含按毛重反推的估算边（非真实尺寸${estTierLabel ? `，当前按${estTierLabel}` : ""}），实际尺寸可能改变尺寸档位与配送费。`
                        : `当前按${estTierLabel}估算商品尺寸档位，可在上方切换标准或手填真实包装尺寸。`}
                    </>
                  )}
                  <br />
                  <b>计费档 {weightBand(d).label}</b> · 基础 {cur(d.fee)} + 燃油{" "}
                  {cur(d.fuel)}
                </p>
              )}
              {kind === "clothes" && (
                <p>
                  {eu
                    ? "服装等特定品类按实重分段计费（旺季服装免峰季加价）。"
                    : "服装专表与佣金分开计算。请核对实际收费分类。"}
                </p>
              )}
              {!eu && p.cat === "鞋靴" && p.type === "auto" && (
                <p>鞋靴暂按普通表估算。可单独改配送费表，保留鞋靴佣金。</p>
              )}
              {compare.length > 0 && (
                <>
                  <table aria-label="价档对比">
                    <thead>
                      <tr>
                        <th>折后价</th>
                        <th>FBA</th>
                        <th>{eu ? "卡航上限" : "海运上限"}</th>
                        <th>空运上限</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compare.map((v) => {
                        const a = scenario(sea, v),
                          b = scenario(air, v);
                        return (
                          <tr key={v}>
                            <td>{cur(v)}</td>
                            <td>{cur((a ?? b)?.fba ?? previewFee(v))}</td>
                            <td>{yuan(a?.cap)}</td>
                            <td>{yuan(b?.cap)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p>
                    {eu ? "卡航" : "海运"} {sea?.c.target ?? "—"}% · 空运{" "}
                    {air?.c.target ?? "—"}% · 手填费用保持不变
                  </p>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
