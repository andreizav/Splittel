import { toMinor, type Bill, type Claim } from "../core/bill.js";
import type { ParsedBillBoard } from "./types.js";

/**
 * Turns the result of the `parse_and_split_bill` tool into a shared bill that friends can open.
 * In a chat "who had what" covers the whole line, and everything unassigned is shared by all.
 */
export function boardToBill(board: ParsedBillBoard): Bill {
  return {
    id: board.bill_id,
    rev: 1,
    title: board.title,
    currency: board.currency,
    items: board.raw_items.map((item, index) => {
      const key = item.item_name.trim().toLowerCase();
      const eaters = board.people
        .map((name) => ({
          name,
          units: (board.assignments[name] ?? []).filter((i) => i.trim().toLowerCase() === key)
            .length,
        }))
        .filter((c) => c.units > 0);
      return {
        id: String(index + 1),
        name: item.item_name,
        qty: item.quantity,
        price: toMinor(item.line_total, board.currency),
        claims: coverLine(eaters, item.quantity),
      };
    }),
    people: board.people,
    seats: board.people.length,
    tipPercent: board.tip_percentage,
    extra: toMinor(board.tax_amount, board.currency),
    splitRest: true,
    createdAt: board.created_at,
  };
}

function coverLine(claims: Claim[], qty: number): Claim[] {
  const taken = claims.reduce((a, c) => a + c.units, 0);
  if (taken === 0 || taken >= qty) return claims;
  return claims.map((c) => ({ ...c, units: (c.units * qty) / taken }));
}
