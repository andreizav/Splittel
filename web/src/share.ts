import { computeSplit, type Bill } from "../../src/core/bill.js";
import type { Language } from "../../src/web/language.js";
import { billUrl, boot } from "./boot.js";
import { formatMoney } from "./money.js";
import type { Texts } from "./texts.js";

/**
 * On Android the link opens the WhatsApp chat list directly; everywhere else, and when WhatsApp is
 * not installed, the official web address does it.
 */
export function whatsappHref(text: string): string {
  const web = `https://wa.me/?text=${encodeURIComponent(text)}`;
  if (boot.inChat || !/Android/i.test(navigator.userAgent)) return web;
  return `intent://send?text=${encodeURIComponent(text)}#Intent;scheme=whatsapp;S.browser_fallback_url=${encodeURIComponent(web)};end`;
}

export const invitation = (bill: Bill, t: Texts): string =>
  `${t.shareText(bill.title)}\n${billUrl(bill.id)}`;

export function summary(bill: Bill, t: Texts, lang: Language): string {
  const split = computeSplit(bill);
  const money = (n: number) => formatMoney(n, bill.currency, lang);
  return [
    ...(bill.title ? [`*${bill.title}*`] : []),
    ...split.people.map((p) => `${p.name}: ${money(p.total)}`),
    ...split.open.map((sum, i) => `${t.guest(split.people.length + i + 1)}: ${money(sum)}`),
    ...(split.left.total > 0 ? [`${t.notMarked}: ${money(split.left.total)}`] : []),
    `${t.total}: ${money(split.total)}`,
    billUrl(bill.id),
  ].join("\n");
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
