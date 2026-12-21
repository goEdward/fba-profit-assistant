import { refresh, type FX } from "../storage/fx";
const product = (url?: string) =>
  /^https:\/\/(?:www\.|smile\.)?amazon\.(?:com|co\.uk|de|it|es|fr)\/(?:[^?#]*\/)?(?:dp|gp\/product|gp\/aw\/d|product)\/[a-z0-9]{10}(?:[/?#]|$)/i.test(
    url ?? "",
  );
const activeKey = (id: number) => "float:" + id;
async function mount(id: number, toggle: boolean) {
  const key = activeKey(id);
  try {
    const [state] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: (toggle: boolean) => {
        const current = document.querySelector(
          '[data-fpa-instance="' + chrome.runtime.id + '"]',
        );
        if (!current) return "new";
        if (toggle) {
          current.dispatchEvent(new Event("fpa-close"));
          return "closed";
        }
        return "active";
      },
      args: [toggle],
    });
    if (state.result === "closed") {
      await chrome.storage.session.remove(key);
      return;
    }
    if (state.result === "new")
      await chrome.scripting.executeScript({
        target: { tabId: id },
        files: ["floating.js"],
      });
    await chrome.storage.session.set({ [key]: true });
  } catch {
    await chrome.storage.session.remove(key);
  }
}
chrome.action.onClicked.addListener((tab) => {
  if (tab.id && product(tab.url)) {
    void mount(tab.id, true);
    return;
  }
  void chrome.sidePanel.open({ windowId: tab.windowId });
});
chrome.tabs.onRemoved.addListener((id) => {
  void chrome.storage.session.remove(activeKey(id));
});
chrome.tabs.onUpdated.addListener((id, info, tab) => {
  if (info.status !== "complete") return;
  const key = activeKey(id);
  void chrome.storage.session.get(key).then((s) => {
    if (!s[key]) return;
    if (!product(tab.url)) return chrome.storage.session.remove(key);
    return mount(id, false);
  });
});
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.kind === "close" && sender.tab?.id) {
    void chrome.storage.session.remove(activeKey(sender.tab.id));
    return;
  }
  if (msg?.kind === "rates") {
    fetch(chrome.runtime.getURL("local-rates.json"))
      .then((r) => r.json())
      .then(reply)
      .catch(() => reply({}));
    return true;
  }
  if (msg?.kind === "fx") {
    chrome.storage.local
      .get("fx")
      .then((s) => refresh(s.fx as FX | undefined, !!msg.force))
      .then(reply)
      .catch(() => reply(null));
    return true;
  }
});
