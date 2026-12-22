import { useState, type ReactNode } from "react";
export function Num({
  label,
  value,
  set,
  hint,
  source,
  tip,
  estimated = false,
}: {
  label: string;
  value?: number;
  set: (n?: number) => void;
  hint?: string;
  source?: string;
  tip?: string;
  estimated?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label
      title={tip ?? source}
      className={estimated ? "fieldEstimated" : undefined}
    >
      <span>
        {label}
        {source && <small className="source">{source}</small>}
      </span>
      <input
        type="number"
        min="0"
        step="any"
        value={
          draft ?? (value === undefined ? "" : +value.toPrecision(12))
        }
        placeholder={hint ?? "待填"}
        onWheel={(e) => e.currentTarget.blur()}
        onFocus={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          const root = e.currentTarget.getRootNode() as Document | ShadowRoot;
          if (root.activeElement === e.currentTarget)
            setDraft(e.currentTarget.value);
          set(e.currentTarget.value === "" ? undefined : e.currentTarget.valueAsNumber);
        }}
      />
    </label>
  );
}
export function Group({
  title,
  children,
  open = false,
  note,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
  note?: string;
}) {
  return (
    <details open={open}>
      <summary>
        {title}
        <small>{note}</small>
      </summary>
      <div className="inner">{children}</div>
    </details>
  );
}
export function Copy({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  const [state, set] = useState("");
  return (
    <button
      disabled={!text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("已复制");
        } catch {
          set("请聚焦侧栏");
        }
        setTimeout(() => set(""), 1400);
      }}
    >
      {state || children}
    </button>
  );
}
export function saveFile(name: string, obj: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
