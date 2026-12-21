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
import type { Rates } from "../rates";
type Draft = Omit<Input, "price"> & { price?: number };
type Rule = Rates["delivery"][number];
const names = { normal: "普通", clothes: "服装", danger: "危险品" };
const usd = (v?: number) => (v === undefined ? "—" : "$" + v.toFixed(2));
const yuan = (v?: number) =>
  v === undefined ? "—" : (v < 0 ? "−" : "") + "¥" + Math.abs(v).toFixed(2);
export function deliveryLabel(p: Draft, rule?: Rule) {
  if (p.fba !== undefined) return "手填含燃油";
  if (p.type === "auto" && !p.cat) return "待选收费类目或配送费表";
  const kind = names[deliveryKind(p)];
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
  p: Draft;
  seasons: Seasons;
  resetDate?: () => void;
  rule?: Rule;
  dispatch?: ReturnType<typeof delivery>;
  previewFee: (price: number) => number | undefined;
  sea?: Row;
  air?: Row;
  onChange: (v: Partial<Input>) => void;
};
export function DeliveryInfo({
  p,
  seasons,
  resetDate,
  rule,
  dispatch: d,
  previewFee,
  sea,
  air,
  onChange,
}: Props) {
  const [open, toggle] = useState(false);
  const price = cents((p.price ?? 0) - p.discount);
  const manual = p.fba !== undefined;
  const kind = deliveryKind(p);
  const threshold = rule?.prices[0];
  const next = rule?.prices[1];
  const edge =
    threshold && next && price > (threshold + next) / 2 ? next : threshold;
  const compare =
    edge && edge > 0.01 && rule && d && !manual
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
          <b>FBA {usd(p.fba ?? d?.total)}</b> {deliveryLabel(p, rule)}
          {!manual && p.type !== "auto" ? " · 指定" : ""}
        </span>
        <span>
          {d?.name} {open ? "▴" : "▾"}
        </span>
      </button>
      <SeasonList rows={seasons} manual={manual} compact />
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
              美西销售日 {p.date} · {resetDate ? "指定" : "自动"}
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
                    ? names[deliveryKind({ ...p, type: "auto" })]
                    : "待选类目"}
                </option>
                <option value="normal">普通</option>
                <option value="clothes">服装</option>
                <option value="danger">危险品</option>
              </select>
            </label>
            <label>
              手填含燃油 $
              <input
                type="number"
                min="0"
                step="0.01"
                value={p.fba ?? ""}
                placeholder={usd(d?.total)}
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
          <SeasonList rows={seasons} manual={manual} />
          {manual ? (
            <p>已固定单件配送费。清空金额后恢复自动计费。</p>
          ) : (
            <>
              {rule && price > 0 && (
                <p>
                  折后商品价 {usd(price)} ·{" "}
                  {price < rule.prices[0]
                    ? "低于 $" + rule.prices[0]
                    : price <= rule.prices[1]
                      ? "$" + rule.prices.join("–$")
                      : "超过 $" + rule.prices[1]}{" "}
                  · 费表 {rule.from}
                </p>
              )}
              {d?.excluded && <p>该类目不适用低价费率，按中间价档计算。</p>}
              {p.discount > 0 && (
                <p>按折后价判断价档，复杂促销请核实实际费率。</p>
              )}
              {d && (
                <p>
                  {d.name} ·{" "}
                  {d.row >= 0 && d.row < 8 ? "实重" : "实重与体积重取大"}{" "}
                  {+(d.lb * 16).toFixed(4)} oz（{+d.lb.toFixed(5)} lb）
                  <br />
                  <b>计费档 {weightBand(d).label}</b> · 基础 {usd(d.fee)} + 燃油{" "}
                  {usd(d.fuel)}
                </p>
              )}
              {kind === "clothes" && (
                <p>服装专表与佣金分开计算。请核对实际收费分类。</p>
              )}
              {p.cat === "鞋靴" && p.type === "auto" && (
                <p>鞋靴暂按普通表估算。可单独改配送费表，保留鞋靴佣金。</p>
              )}
              {compare.length > 0 && (
                <>
                  <table aria-label="价档对比">
                    <thead>
                      <tr>
                        <th>折后价</th>
                        <th>FBA</th>
                        <th>海运上限</th>
                        <th>空运上限</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compare.map((v) => {
                        const a = scenario(sea, v),
                          b = scenario(air, v);
                        return (
                          <tr key={v}>
                            <td>{usd(v)}</td>
                            <td>{usd((a ?? b)?.fba ?? previewFee(v))}</td>
                            <td>{yuan(a?.cap)}</td>
                            <td>{yuan(b?.cap)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p>
                    海运 {sea?.c.target ?? "—"}% · 空运 {air?.c.target ?? "—"}%
                    · 手填费用保持不变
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
