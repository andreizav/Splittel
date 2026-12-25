import { decimals, toMajor, toMinor } from "../../src/core/bill.js";
import type { Language } from "../../src/web/language.js";

const LOCALE: Record<Language, string> = { en: "en-IL", he: "he-IL", ru: "ru-RU" };

/** The first ones are what people here meet most; the rest is any three-letter code. */
export const CURRENCIES = ["ILS", "USD", "EUR", "RUB", "GBP", "UAH", "GEL", "TRY", "THB", "AED", "CZK", "PLN", "HUF", "JPY"];

export function formatMoney(minor: number, currency: string, lang: Language): string {
  const value = toMajor(minor, currency);
  const options = {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    trailingZeroDisplay: "stripIfInteger",
  } as Intl.NumberFormatOptions;
  try {
    return new Intl.NumberFormat(LOCALE[lang], options).format(value);
  } catch {
    return `${value} ${currency}`;
  }
}

export function currencyName(code: string, lang: Language): string {
  try {
    return new Intl.DisplayNames(LOCALE[lang], { type: "currency" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Text for an input field: "58.5", without the sign of the currency. */
export function toInput(minor: number, currency: string): string {
  const value = toMajor(minor, currency);
  return Number.isInteger(value) ? String(value) : value.toFixed(decimals(currency));
}

/** Understands "58,5" as well as "58.5"; `null` when it is not an amount. */
export function fromInput(text: string, currency: string): number | null {
  const clean = text.replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(clean)) return null;
  return toMinor(Number(clean), currency);
}

/** The same amount in the smallest units of another currency (58.50 ₪ → 59 ¥). */
export function rescale(minor: number, from: string, to: string): number {
  return toMinor(toMajor(minor, from), to);
}
