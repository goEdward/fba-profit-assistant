import type { seasonalFees } from "../calculations/fees";
import { MARKETS, type Market } from "../rates";

export type Seasons = ReturnType<typeof seasonalFees>;
const short = (iso: string) => iso.slice(2).replaceAll("-", ".");
export function SeasonList({
  rows,
  manual,
  compact = false,
  market = "US",
}: {
  rows: Seasons;
  manual: boolean;
  compact?: boolean;
  market?: Market;
}) {
  const meta = MARKETS[market];
  const amount = (v?: number) =>
    v === undefined ? "—" : meta.symbol + v.toFixed(2);
  const active = rows.find((r) => r.selected);
  if (compact) {
    if (!rows.some((r) => r.fee)) return null;
    // One price per delivery season on the collapsed strip. Use the selected
    // subperiod or the closest one. The expanded list retains all subperiods.
    const periods = rows.filter(
      (r, i) =>
        r.selected ||
        (active && r.from > active.from
          ? rows[i - 1]?.period !== r.period
          : rows[i + 1]?.period !== r.period),
    );
    return (
      <div className="seasonStrip" aria-label="各季含燃油配送费参考">
        {periods.map((r) => (
          <span
            key={r.from}
            title={r.from + " 至 " + r.to + (r.reason ? " · " + r.reason : "")}
            data-active={r.selected && !manual}
          >
            {r.period.slice(2, 4)}年{r.peak ? "旺季" : "非旺季"}{" "}
            <b>{amount(r.fee?.total)}</b>
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="seasonList" aria-label="各期配送费明细">
      <p>
        {manual
          ? "已采用手填金额，各期均仅供参考"
          : active?.fee
            ? "仅高亮期计入测算，其余仅供参考"
            : "当前无自动报价，以下仅供参考"}
      </p>
      <div className="seasonRow">
        <span>{meta.dateLabel.replace("销售日", "日期")} · 年.月.日</span>
        <span>基础</span>
        <span>燃油</span>
        <span>合计</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.from}
          className="seasonRow"
          data-active={r.selected && !manual}
          title={r.reason}
        >
          <span>
            {r.peak ? "旺季" : "非旺季"} {short(r.from)}–{short(r.to)}
          </span>
          {r.fee ? (
            <>
              <span>{amount(r.fee.fee)}</span>
              <span>{amount(r.fee.fuel)}</span>
              <b>{amount(r.fee.total)}</b>
            </>
          ) : (
            <span className="unavailable">{r.reason}</span>
          )}
        </div>
      ))}
    </div>
  );
}
