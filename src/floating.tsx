import { createRoot } from "react-dom/client";
import { App } from "./sidepanel/App";
import style from "./sidepanel/style.css";
import extra from "./floating.css";
if (!document.querySelector('[data-fpa-instance="' + chrome.runtime.id + '"]'))
  mount();
function mount() {
  const host = document.createElement("div");
  host.setAttribute("data-fpa-instance", chrome.runtime.id);
  host.style.cssText =
    "all:initial;position:fixed!important;z-index:2147483646!important;right:16px;top:88px;display:block!important;";
  const shadow = host.attachShadow({ mode: "closed" });
  const css = document.createElement("style");
  css.textContent = style + extra;
  const container = document.createElement("div");
  container.className = "overlay";
  shadow.append(css, container);
  document.documentElement.appendChild(host);
  const root = createRoot(container);
  function close(notify = true) {
    window.removeEventListener("resize", fit);
    root.unmount();
    host.remove();
    if (notify && chrome.runtime?.id)
      void chrome.runtime.sendMessage({ kind: "close" }).catch(() => {});
  }
  host.addEventListener("fpa-close", () => close(false), { once: true });
  function move(x: number, y: number) {
    host.style.right = "auto";
    host.style.left =
      Math.max(
        4,
        Math.min(innerWidth - Math.min(354, innerWidth - 12) - 5, x),
      ) + "px";
    host.style.top = Math.max(4, Math.min(innerHeight - 52, y)) + "px";
    host.style.setProperty(
      "--available",
      Math.max(48, innerHeight - parseFloat(host.style.top) - 6) + "px",
    );
  }
  function fit() {
    move(host.offsetLeft, host.offsetTop);
  }
  window.addEventListener("resize", fit);
  let start: number[] | undefined;
  container.addEventListener("pointerdown", (ev) => {
    const el = ev.target as HTMLElement;
    if (!el.closest("header") || el.closest("button") || ev.button !== 0)
      return;
    start = [ev.clientX - host.offsetLeft, ev.clientY - host.offsetTop];
    container.setPointerCapture(ev.pointerId);
  });
  container.addEventListener("pointermove", (ev) => {
    if (start) move(ev.clientX - start[0], ev.clientY - start[1]);
  });
  container.addEventListener("lostpointercapture", () => {
    start = undefined;
  });
  for (const event of ["keydown", "keyup", "keypress", "click"])
    container.addEventListener(event, (e) => e.stopPropagation());
  root.render(<App onClose={() => close()} />);
  requestAnimationFrame(fit);
}
