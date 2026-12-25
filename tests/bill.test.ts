import { describe, expect, it } from "vitest";
import {
  allocate,
  applyOp,
  computeSplit,
  freeUnits,
  toMajor,
  toMinor,
  type Bill,
  type BillOp,
} from "../src/core/bill.js";

function bill(patch: Partial<Bill> = {}): Bill {
  return {
    id: "b",
    rev: 1,
    title: "Cafe",
    currency: "ILS",
    items: [
      { id: "1", name: "Steak", qty: 1, price: 9000, claims: [] },
      { id: "2", name: "Beer", qty: 3, price: 9000, claims: [] },
      { id: "3", name: "Wine", qty: 1, price: 10000, claims: [] },
    ],
    people: ["Dan"],
    seats: 3,
    tipPercent: 10,
    extra: 0,
    splitRest: false,
    createdAt: "2026-12-25T00:00:00.000Z",
    ...patch,
  };
}

const run = (start: Bill, ...ops: BillOp[]): Bill =>
  ops.reduce((b, op) => {
    const next = applyOp(b, op);
    if (!next) throw new Error(`refused: ${JSON.stringify(op)}`);
    return next;
  }, start);

const claim = (item: string, name: string, units = 1): BillOp => ({
  type: "claim",
  item,
  name,
  units,
});

const sumOf = (b: Bill): number => {
  const s = computeSplit(b);
  return [...s.people.map((p) => p.total), ...s.open, s.left.total].reduce((a, c) => a + c, 0);
};

describe("splitting a bill", () => {
  it("never loses or invents a coin", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let round = 0; round < 400; round++) {
      const people = ["A", "B", "C", "D", "E"].slice(0, rnd(6));
      const b = bill({
        people,
        seats: Math.max(1, people.length + rnd(4)),
        tipPercent: rnd(21),
        extra: rnd(3000) - 1000,
        splitRest: rnd(2) === 1,
        items: Array.from({ length: 1 + rnd(8) }, (_, i) => ({
          id: String(i + 1),
          name: `Dish ${i}`,
          qty: 1 + rnd(4),
          price: 1000 + rnd(20000),
          claims: people.filter(() => rnd(2) === 1).map((name) => ({ name, units: 1 + rnd(3) })),
        })),
      });
      const s = computeSplit(b);
      expect(sumOf(b)).toBe(s.total);
      expect(s.total).toBe(s.subtotal + s.extra + s.tip);
    }
  });

  it("charges only for marked dishes and shows what is left", () => {
    const b = run(bill(), claim("1", "Dan"));
    const s = computeSplit(b);
    expect(s.people[0]).toMatchObject({ name: "Dan", food: 9000, tip: 900, total: 9900 });
    expect(s.left).toMatchObject({ food: 19000, total: 20900 });
    expect(s.open).toEqual([]);
  });

  it("charges one of three beers as a third of the line", () => {
    const b = run(bill(), claim("2", "Dan"));
    expect(computeSplit(b).people[0]!.food).toBe(3000);
    expect(freeUnits(b.items[1]!)).toBe(2);
    const all = run(b, claim("2", "Dan", 3));
    expect(computeSplit(all).people[0]!.food).toBe(9000);
  });

  it("shares one dish between everyone who marked it", () => {
    const b = run(bill(), claim("3", "Dan"), claim("3", "Noa"), claim("3", "Avi"));
    expect(computeSplit(b).people.map((p) => p.food)).toEqual([3333, 3333, 3334]);
  });

  it("splits the rest equally between all seats, with or without a name", () => {
    const b = run(bill({ splitRest: true, tipPercent: 0 }), claim("1", "Dan"));
    const s = computeSplit(b);
    // Dan: his steak and a third of beer and wine; two friends have not joined yet.
    expect(s.people[0]!.total).toBe(9000 + 3000 + 3333);
    expect(s.open).toHaveLength(2);
    expect(s.left.total).toBe(0);
    expect(sumOf(b)).toBe(28000);
  });

  it("removes a mark completely", () => {
    const b = run(bill(), claim("1", "Dan"), claim("1", "Dan", 0));
    expect(b.items[0]!.claims).toEqual([]);
    expect(computeSplit(b).people[0]!.total).toBe(0);
  });

  it("knows a person by name in any letter case and adds a seat when needed", () => {
    const b = run(bill({ seats: 1 }), claim("1", "dan"), { type: "join", name: " Noa " });
    expect(b.people).toEqual(["Dan", "Noa"]);
    expect(b.seats).toBe(2);
  });

  it("renames and removes people together with their marks", () => {
    const b = run(bill(), claim("1", "Dan"), { type: "rename", name: "Dan", to: "Daniel" });
    expect(b.items[0]!.claims).toEqual([{ name: "Daniel", units: 1 }]);
    expect(applyOp(run(b, { type: "join", name: "Noa" }), { type: "rename", name: "Noa", to: "daniel" })).toBeNull();
    const left = run(b, { type: "leave", name: "Daniel" });
    expect(left.people).toEqual([]);
    expect(left.items[0]!.claims).toEqual([]);
  });

  it("keeps the marks of a line when the bill is edited", () => {
    const b = run(bill(), claim("1", "Dan"), {
      type: "edit",
      edit: {
        items: [
          { id: "1", name: "Steak", qty: 1, price: 9500 },
          { name: "Water", qty: 1, price: 1200 },
        ],
      },
    });
    expect(b.items.map((i) => [i.id, i.name, i.claims.length])).toEqual([
      ["1", "Steak", 1],
      ["4", "Water", 0],
    ]);
  });

  it("refuses changes that make no sense", () => {
    expect(applyOp(bill(), claim("99", "Dan"))).toBeNull();
    expect(applyOp(bill(), { type: "join", name: "   " })).toBeNull();
  });

  it("gives odd coins to different people in turn", () => {
    expect(allocate(100, [1, 1, 1], 0)).toEqual([34, 33, 33]);
    expect(allocate(100, [1, 1, 1], 1)).toEqual([33, 34, 33]);
    expect(allocate(-100, [1, 1, 1], 2)).toEqual([-33, -33, -34]);
  });

  it("respects currencies without small coins", () => {
    expect(toMinor(12.34, "ILS")).toBe(1234);
    expect(toMinor(1200, "JPY")).toBe(1200);
    expect(toMajor(1200, "JPY")).toBe(1200);
  });
});
