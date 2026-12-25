import type { Bill } from "../../src/core/bill.js";
import { boot } from "./boot.js";

/**
 * The page inside a chat (MCP Apps, protocol 2026-01-26): the host sends the result of
 * `parse_and_split_bill`, the page reports its height and asks the host to open links.
 */

interface ToolResult {
  _meta?: { app_bill?: Bill; app_bill_key?: string };
}
interface Message {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: { hostContext?: HostContext };
}
interface HostContext {
  theme?: "light" | "dark";
}

let nextId = 1;
const post = (message: object) => window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
const notify = (method: string, params: object = {}) => post({ method, params });
const ask = (method: string, params: object) => {
  const id = nextId++;
  post({ id, method, params });
  return id;
};

function applyContext(context: HostContext | undefined): void {
  if (context?.theme) document.documentElement.dataset.theme = context.theme;
}

export function connectChat(onBill: (bill: Bill, key: string | undefined) => void): void {
  if (!boot.inChat || window.parent === window) return;

  let hello = 0;
  window.addEventListener("message", (event: MessageEvent<Message>) => {
    if (event.source !== window.parent || !event.data) return;
    const { id, method, params, result } = event.data;
    if (id === hello && result) {
      applyContext(result.hostContext);
      notify("ui/notifications/initialized");
      new ResizeObserver(() =>
        notify("ui/notifications/size-changed", {
          width: document.documentElement.scrollWidth,
          height: document.body.offsetHeight,
        })
      ).observe(document.body);
    } else if (method === "ui/notifications/tool-result") {
      const meta = (params as ToolResult)._meta;
      if (meta?.app_bill) onBill(meta.app_bill, meta.app_bill_key);
    } else if (method === "ui/notifications/host-context-changed") {
      applyContext(params as HostContext);
    } else if (method === "ui/resource-teardown" && id !== undefined) {
      post({ id, result: {} });
    }
  });
  hello = ask("ui/initialize", {
    appInfo: { name: "Splittel", version: "2.0.0" },
    appCapabilities: {},
    protocolVersion: "2026-01-26",
  });

  document.addEventListener("click", (event) => {
    const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link || !link.href.startsWith("http")) return;
    event.preventDefault();
    ask("ui/open-link", { url: link.href });
  });
}
