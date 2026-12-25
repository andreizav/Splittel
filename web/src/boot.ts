import type { Bill } from "../../src/core/bill.js";

interface Boot {
  bill: Bill | null;
  missing?: boolean;
  /** Set only inside a chat, where the page has no address of its own. */
  apiBase?: string;
}

const given = JSON.parse(document.getElementById("boot")?.textContent ?? "{}") as Partial<Boot>;

export const boot = {
  bill: given.bill ?? null,
  missing: given.missing ?? false,
  apiBase: given.apiBase ?? "",
  /** The page is shown inside a chat such as Gemini. */
  inChat: Boolean(given.apiBase),
};

export const pageUrl = (path: string): string => `${boot.apiBase || location.origin}${path}`;
export const billUrl = (id: string): string => pageUrl(`/b/${id}`);
