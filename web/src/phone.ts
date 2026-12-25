import type { Bill } from "../../src/core/bill.js";
import { pickLanguage, type Language } from "../../src/web/language.js";
import type { Draft } from "./Review.js";

/** What this phone remembers. Works without storage too (private mode, a widget in a chat). */

const PREFIX = "splittel.";

const memory = new Map<string, unknown>();

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return memory.get(key) as T | undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    memory.set(key, value);
  }
}

export interface KnownBill {
  bill: Bill;
  /** Lets this phone edit and delete the bill; only the author has it. */
  key?: string;
  /** Who I am in this bill. */
  me?: string;
  openedAt: number;
}

const KEEP = 30;

export const phone = {
  language: (): Language => pickLanguage(read<string>("lang"), navigator.languages.join(",")),
  setLanguage: (lang: Language) => write("lang", lang),

  name: () => read<string>("name") ?? "",
  setName: (name: string) => write("name", name),

  /** The currency of the last bill helps to read the next receipt. */
  currency: () => read<string>("currency") ?? "ILS",
  setCurrency: (code: string) => write("currency", code),

  draft: () => read<Draft>("draft"),
  setDraft: (draft: Draft | undefined) => write("draft", draft),

  bills: (): KnownBill[] => read<KnownBill[]>("bills") ?? [],
  bill: (id: string): KnownBill | undefined => phone.bills().find((b) => b.bill.id === id),
  remember(known: KnownBill): void {
    const others = phone.bills().filter((b) => b.bill.id !== known.bill.id);
    write("bills", [known, ...others].slice(0, KEEP));
  },
  forget: (id: string) =>
    write(
      "bills",
      phone.bills().filter((b) => b.bill.id !== id)
    ),

  clear(): void {
    memory.clear();
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      // Nothing was stored.
    }
  },
};
