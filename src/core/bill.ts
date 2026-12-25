/**
 * The shared bill: one model and one calculation for the server and the phone.
 * No imports on purpose, this file is bundled into the page as well.
 *
 * Money is kept in whole minor units (agorot, kopecks, cents), so every split
 * adds up to the total exactly.
 */

export interface Claim {
  /** Name of the person inside this bill. */
  name: string;
  /** How many portions of the line the person had. */
  units: number;
}

export interface BillItem {
  id: string;
  name: string;
  /** Portions in the line, as printed on the receipt. */
  qty: number;
  /** Price of the whole line in minor units. */
  price: number;
  claims: Claim[];
}

export interface Bill {
  id: string;
  /** Grows with every change, so that an older answer never replaces a newer one. */
  rev: number;
  title: string;
  currency: string;
  items: BillItem[];
  /** People who marked themselves; the first one created the bill. */
  people: string[];
  /** How many people share the bill, never less than `people.length`. */
  seats: number;
  tipPercent: number;
  /** Tax and service (plus) or a discount (minus) on top of the lines, in minor units. */
  extra: number;
  /** Split everything nobody marked equally between all seats. */
  splitRest: boolean;
  createdAt: string;
  /** Language of the author, for the preview of the link in a messenger. */
  lang?: string;
}

export interface SharedLine {
  id: string;
  amount: number;
}

export interface PersonShare {
  name: string;
  lines: SharedLine[];
  food: number;
  extra: number;
  tip: number;
  total: number;
}

export interface Split {
  subtotal: number;
  extra: number;
  tip: number;
  total: number;
  people: PersonShare[];
  /** Totals of the seats without a name, only when the rest is split equally. */
  open: number[];
  /** What nobody marked yet, only when the rest is not split. */
  left: { lines: SharedLine[]; food: number; total: number };
}

export const LIMITS = {
  items: 150,
  people: 30,
  itemName: 120,
  personName: 40,
  title: 80,
  qty: 99,
  /** Ten million in the main unit of a two-decimal currency. */
  money: 1_000_000_000,
} as const;

/** Splits `total` by `weights` without losing a unit; `shift` rotates who gets the odd one. */
export function allocate(total: number, weights: number[], shift = 0): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const safe = weights.map((w) => (w > 0 ? w : 0));
  const sum = safe.reduce((a, b) => a + b, 0);
  const eff = sum > 0 ? safe : safe.map(() => 1);
  const denom = sum > 0 ? sum : n;
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);

  const quotas = eff.map((w) => (abs * w) / denom);
  const parts = quotas.map((q) => Math.floor(q + 1e-9));
  let rest = abs - parts.reduce((a, b) => a + b, 0);
  const order = quotas
    .map((q, i) => ({ i, frac: q - parts[i]!, turn: (i - shift + n * 1000) % n }))
    .filter((o) => eff[o.i]! > 0)
    .sort((a, b) => (Math.abs(b.frac - a.frac) > 1e-9 ? b.frac - a.frac : a.turn - b.turn));
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) parts[order[k]!.i]! += 1;
  return parts.map((p) => (p === 0 ? 0 : p * sign));
}

export function computeSplit(bill: Bill): Split {
  const names = bill.people;
  const seats = Math.max(bill.seats, names.length, 1);
  const openCount = seats - names.length;
  // One bucket per person, one per nameless seat, the last one is "nobody yet".
  const buckets = seats + 1;
  const food: number[] = new Array(buckets).fill(0);
  const lines: SharedLine[][] = Array.from({ length: buckets }, () => []);

  bill.items.forEach((item, row) => {
    const units = names.map((n) => claimedUnits(item, n));
    const taken = units.reduce((a, b) => a + b, 0);
    const free = Math.max(0, item.qty - taken);
    const parts = allocate(item.price, [...units, free], row);
    const rest = taken === 0 ? item.price : parts[names.length]!;
    const share: number[] = new Array(buckets).fill(0);
    if (taken > 0) names.forEach((_, i) => (share[i] = parts[i]!));
    if (bill.splitRest) {
      allocate(rest, new Array(seats).fill(1), row).forEach((v, i) => (share[i]! += v));
    } else {
      share[seats] = rest;
    }
    share.forEach((amount, i) => {
      if (amount === 0) return;
      food[i]! += amount;
      lines[i]!.push({ id: item.id, amount });
    });
  });

  const subtotal = food.reduce((a, b) => a + b, 0);
  const tip = Math.round((subtotal * bill.tipPercent) / 100);
  // Without a single priced line the extras have nobody to follow: spread them over the seats.
  const base = subtotal > 0 ? food : food.map((_, i) => (i < seats ? 1 : 0));
  const extras = allocate(bill.extra, base);
  const tips = allocate(tip, base);
  const total = (i: number): number => food[i]! + extras[i]! + tips[i]!;

  return {
    subtotal,
    extra: bill.extra,
    tip,
    total: subtotal + bill.extra + tip,
    people: names.map((name, i) => ({
      name,
      lines: lines[i]!,
      food: food[i]!,
      extra: extras[i]!,
      tip: tips[i]!,
      total: total(i),
    })),
    open: bill.splitRest
      ? Array.from({ length: openCount }, (_, k) => total(names.length + k))
      : [],
    left: { lines: lines[seats]!, food: food[seats]!, total: total(seats) },
  };
}

export function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

export function claimedUnits(item: BillItem, name: string): number {
  return item.claims.find((c) => sameName(c.name, name))?.units ?? 0;
}

/** Portions of the line that nobody marked. */
export function freeUnits(item: BillItem): number {
  return Math.max(0, item.qty - item.claims.reduce((a, c) => a + c.units, 0));
}

export interface BillEdit {
  title?: string;
  currency?: string;
  items?: Array<Pick<BillItem, "name" | "qty" | "price"> & { id?: string }>;
  seats?: number;
  tipPercent?: number;
  extra?: number;
  splitRest?: boolean;
}

export type BillOp =
  | { type: "join"; name: string }
  | { type: "rename"; name: string; to: string }
  | { type: "leave"; name: string }
  | { type: "claim"; item: string; name: string; units: number }
  | { type: "edit"; edit: BillEdit };

/** Everyone with the link may mark dishes; only the author may change the bill itself. */
export function needsKey(op: BillOp): boolean {
  return op.type === "edit";
}

export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, LIMITS.personName);
}

function withPerson(bill: Bill, raw: string): { people: string[]; name: string } | null {
  const name = cleanName(raw);
  if (!name) return null;
  const known = bill.people.find((p) => sameName(p, name));
  if (known) return { people: bill.people, name: known };
  if (bill.people.length >= LIMITS.people) return null;
  return { people: [...bill.people, name], name };
}

/**
 * Applies one change and returns a new bill, or `null` when the change makes no sense
 * (an unknown dish, an empty name). Runs on the phone first and on the server after it.
 */
export function applyOp(bill: Bill, op: BillOp): Bill | null {
  const next = change(bill, op);
  if (!next) return null;
  return { ...next, seats: Math.max(next.seats, next.people.length, 1), rev: bill.rev + 1 };
}

function change(bill: Bill, op: BillOp): Bill | null {
  switch (op.type) {
    case "join": {
      const who = withPerson(bill, op.name);
      return who && { ...bill, people: who.people };
    }
    case "leave": {
      return {
        ...bill,
        people: bill.people.filter((p) => !sameName(p, op.name)),
        items: bill.items.map((i) => ({
          ...i,
          claims: i.claims.filter((c) => !sameName(c.name, op.name)),
        })),
      };
    }
    case "rename": {
      const to = cleanName(op.to);
      const taken = bill.people.some((p) => sameName(p, to) && !sameName(p, op.name));
      if (!to || taken || !bill.people.some((p) => sameName(p, op.name))) return null;
      return {
        ...bill,
        people: bill.people.map((p) => (sameName(p, op.name) ? to : p)),
        items: bill.items.map((i) => ({
          ...i,
          claims: i.claims.map((c) => (sameName(c.name, op.name) ? { ...c, name: to } : c)),
        })),
      };
    }
    case "claim": {
      if (!bill.items.some((i) => i.id === op.item)) return null;
      const units = Math.min(LIMITS.qty, Math.max(0, op.units));
      const who = withPerson(bill, op.name);
      if (!who) return null;
      return {
        ...bill,
        people: who.people,
        items: bill.items.map((i) => {
          if (i.id !== op.item) return i;
          const others = i.claims.filter((c) => !sameName(c.name, who.name));
          return { ...i, claims: units > 0 ? [...others, { name: who.name, units }] : others };
        }),
      };
    }
    case "edit": {
      const { items, ...rest } = op.edit;
      const defined = Object.fromEntries(
        Object.entries(rest).filter(([, v]) => v !== undefined)
      ) as Partial<Bill>;
      return { ...bill, ...defined, ...(items ? { items: mergeItems(bill.items, items) } : {}) };
    }
  }
}

/** Keeps the marks of the lines that stay; new lines get the next free id. */
function mergeItems(old: BillItem[], edited: NonNullable<BillEdit["items"]>): BillItem[] {
  let last = old.reduce((max, i) => Math.max(max, Number(i.id) || 0), 0);
  return edited.map((e) => {
    const before = e.id ? old.find((o) => o.id === e.id) : undefined;
    return {
      id: before?.id ?? String(++last),
      name: e.name,
      qty: e.qty,
      price: e.price,
      claims: before?.claims ?? [],
    };
  });
}

/** Digits after the point in this currency (2 for ₪, 0 for ¥). */
export function decimals(currency: string): number {
  try {
    return (
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

export function toMinor(amount: number, currency: string): number {
  return Math.round((amount + Number.EPSILON) * 10 ** decimals(currency));
}

export function toMajor(minor: number, currency: string): number {
  return minor / 10 ** decimals(currency);
}
