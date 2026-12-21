import { autoEstimateEnabled } from "../calculations/package";
import { commit } from "../storage/changes";
import { useState } from "react";
import {
  channel,
  splitSettings,
  settingsSchema,
  type Settings,
  type Route,
} from "../storage/model";
import { builtin, rateSchema } from "../rates";
import { Num, Group, saveFile } from "./controls";
import { type FX } from "../storage/fx";
type Set = (s: Settings) => void;
function Channel({
  c,
  set,
  remove,
}: {
  c: Route;
  set: (v: Route) => void;
  remove: () => void;
}) {
  const patch = (v: Partial<Route>) => set({ ...c, ...v });
  const field = (k: keyof Route, label: string) => (
    <Num label={label} value={c[k] as number} set={(n) => patch({ [k]: n })} />
  );
  return (
    <Group title={c.name || "未命名"} note={"US · " + (c.target ?? "—") + "%"}>
      <div className="grid">
        <label>
          名称
          <input
            value={c.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <label>
          运输类型
          <select
            value={c.kind}
            onChange={(e) => patch({ kind: e.target.value as Route["kind"] })}
          >
            <option value="sea">海运</option>
            <option value="air">空运</option>
          </select>
        </label>
        <label>
          计费方式
          <select
            value={c.method}
            onChange={(e) =>
              patch({ method: e.target.value as Route["method"] })
            }
          >
            {Object.entries({
              actual: "实重",
              volume: "体积重",
              max: "实重 / 体积重取大",
              cube: "按方",
              fixed: "单件手填",
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {field("target", "目标利润率 %")}
        {c.method === "cube" ? (
          field("perCube", "¥ / m³")
        ) : c.method === "fixed" ? (
          field("fixed", "¥ / 件（基础）")
        ) : (
          <>
            {field("perKg", "¥ / kg")}
            {field("divisor", "泡重系数 · 如 5000 / 6000")}
            {field("min", "整票起计 kg")}
            {field("step", "整票进位 kg · 0 不进位")}
          </>
        )}
        {c.method !== "fixed" && (
          <>
            <label>
              估算模式
              <select
                value={+c.carton}
                onChange={(e) => patch({ carton: e.target.value === "1" })}
              >
                <option value={0}>快速 · 包装</option>
                <option value={1}>准确 · 外箱</option>
              </select>
            </label>
            {field("units", "每箱件数")}
            {field("boxes", "同规格箱数")}
            {c.min > 0 && c.units * c.boxes === 1 && c.method !== "cube" && (
              <label>
                <input
                  type="checkbox"
                  checked={c.singleShipment ?? false}
                  onChange={(e) => patch({ singleShipment: e.target.checked })}
                />
                确认整票仅一件，适用起计重
              </label>
            )}
            {c.carton ? (
              <>
                {field("length", "箱长 cm")}
                {field("width", "箱宽 cm")}
                {field("height", "箱高 cm")}
                {field("gross", "整箱毛重 kg")}
              </>
            ) : (
              field("tare", "单箱皮重 kg")
            )}
          </>
        )}
        {field("fee", "单件附加 ¥")}
        {field("extra", "其他每件 ¥")}
        {(["dutyIncluded", "clearIncluded"] as const).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={c[k]}
              onChange={(e) => patch({ [k]: e.target.checked })}
            />
            {k === "dutyIncluded" ? "含关税" : "含清关及尾程"}
          </label>
        ))}
      </div>
      <p>
        整票 = 每箱件数 ×
        箱数。最低重量和进位按整票应用，按方和手填不适用。整箱毛重已含箱皮。
      </p>
      <button className="danger" onClick={remove}>
        删除此渠道
      </button>
    </Group>
  );
}
export function Preferences({
  importCommon,
  sku,
  s,
  set,
  fx,
  refresh,
  status,
}: {
  importCommon: (s: Settings) => Promise<void>;
  sku: string;
  s: Settings;
  set: Set;
  fx?: FX;
  refresh: () => void;
  status: string;
}) {
  const patch = (v: Partial<Settings>) => set({ ...s, ...v });
  const field = (k: keyof Settings, label: string, hint?: string) => (
    <Num
      label={label}
      value={s[k] as number}
      hint={hint}
      set={(n) => patch({ [k]: n })}
    />
  );
  const [error, err] = useState(""),
    [level, edit] = useState<number>();
  const rates = s.rates ?? builtin;
  const upload = (config: boolean) => (
    <label className="button">
      导入{config ? "配置" : "费率"}
      <input
        hidden
        type="file"
        accept=".json"
        disabled={error === "正在导入…"}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          err("正在导入…");
          try {
            if (f.size > 2000000) throw Error();
            const obj = JSON.parse(await f.text());
            if (config) {
              if (obj.market !== "US" || obj.version !== 1) throw Error();
              const imported = settingsSchema.parse(obj.settings);
              await importCommon({
                ...imported,
                estimatePreferenceSet: imported.allowItemEstimate !== undefined,
              });
            } else {
              const before = splitSettings(s).common;
              const after = settingsSchema.parse({
                ...before,
                rates: rateSchema.parse(obj),
              });
              await commit({ type: "settings", before, after, sku: "" });
            }
            err("已导入并保存 · 请复核来源");
          } catch {
            err("导入或保存失败，检查 JSON、日期范围、金额及存储空间");
          }
        }}
      />
    </label>
  );
  return (
    <>
      <Group title="物流渠道" open note="美国 · CNY">
        <p>
          报价按本机预设或手填，请核对。首个海运、空运渠道用于主卡。报价和计费模式全站通用。装箱参数及手填单件头程
          {sku ? "仅保存到 " + sku : "在手动测算时临时使用"}。
        </p>
        {s.routes.map((c, i) => (
          <Channel
            key={c.id}
            c={c}
            set={(v) =>
              patch({ routes: s.routes.map((x, j) => (j === i ? v : x)) })
            }
            remove={() => patch({ routes: s.routes.filter((_, j) => j !== i) })}
          />
        ))}
        <div className="buttons">
          {["海运", "空运"].map((x, i) => (
            <button
              key={x}
              onClick={() =>
                patch({ routes: [...s.routes, channel("新增" + x, !!i)] })
              }
            >
              ＋ {x}
            </button>
          ))}
        </div>
      </Group>
      <label>
        <input
          type="checkbox"
          checked={autoEstimateEnabled(s)}
          onChange={(e) =>
            patch({
              allowItemEstimate: e.target.checked,
              estimatePreferenceSet: true,
            })
          }
        />
        缺包装时自动用商品自身规格估算缺项并提示
      </label>
      <Group title="汇率与成本预设" open note="估算 · US">
        <p>
          Frankfurter ·{" "}
          {fx
            ? fx.rate +
              " / " +
              fx.date +
              " · 获取于 " +
              new Date(fx.updated).toLocaleString()
            : "无缓存"}{" "}
          {status} <button onClick={refresh}>刷新</button>
        </p>
        <div className="grid">
          {field("fx", "结算汇率 ¥ / $", "自动")}
          {field("spread", "汇损及手续费 %")}
          {field("placement", "入库配置 $ / 件", "需确认")}
          {field("days", "预计仓储天数")}
          {field("util", "旧制利用率附加 $/ft³/月")}
          {field("ad", "广告 TACOS %")}
          {field("returns", "退货率 %")}
          {field("loss", "每笔退货损失 ¥")}
          {field("writeoff", "另损采购价 %")}
          {field("airLow", "空运参考利润率 %")}
        </div>
        <p>
          退货按概率 ×（固定净损失 + 采购价 ×
          报损率）。旧制附加仅在适用时填写，按库龄超过 30 天估计。
        </p>
      </Group>
      <Group title="利润率档位" note="点选移除">
        <div className="buttons">
          {s.levels.map((x) => (
            <button
              key={x}
              onClick={() => patch({ levels: s.levels.filter((y) => y !== x) })}
            >
              {x}% ×
            </button>
          ))}
        </div>
        <div className="line">
          <Num label="新档位 %" value={level} set={edit} />
          <button
            disabled={
              level === undefined ||
              level < 0 ||
              level >= 100 ||
              s.levels.includes(level)
            }
            onClick={() => {
              patch({ levels: [...s.levels, level!].sort((a, b) => a - b) });
              edit(undefined);
            }}
          >
            添加
          </button>
        </div>
      </Group>
      <Group title="费率与数据" note={s.rates ? "用户导入" : "内置表"}>
        <p>
          日期区间首尾均含。导出 JSON
          后可编辑再导入。配置含美国站预设和自定义表，不含商品、装箱、手填头程、汇率缓存。导入会替换对应设置。
        </p>
        <div className="buttons">
          <button
            onClick={() =>
              saveFile("US-settings", {
                market: "US",
                version: 1,
                settings: {
                  ...splitSettings(s).common,
                  allowItemEstimate: autoEstimateEnabled(s),
                  estimatePreferenceSet: true,
                },
              })
            }
          >
            导出配置
          </button>
          {upload(true)}
          <button onClick={() => saveFile("US-rates", rates)}>导出费率</button>
          {upload(false)}
          {s.rates && (
            <button onClick={() => patch({ rates: undefined })}>
              恢复内置表
            </button>
          )}
        </div>
        {error && <p className="alert">{error}</p>}
        {Object.values(rates)
          .flat()
          .map((x) => (
            <p key={x.type + x.from}>
              <a target="_blank" rel="noreferrer" href={x.source}>
                {
                  {
                    size: "仓储尺寸",
                    delivery: "配送",
                    storage: "仓储",
                    referral: "佣金",
                    fuel: "燃油",
                    placement: "入库配置",
                  }[x.type]
                }{" "}
                ↗
              </a>{" "}
              {x.from} 至 {x.to}
              <br />
              {x.scope} · {s.rates ? "文件声明" : "核对"} {x.checked}
            </p>
          ))}
      </Group>
    </>
  );
}
