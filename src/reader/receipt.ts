import { z } from "zod";
import { LIMITS } from "../core/bill.js";
import { currencyCode } from "../core/schema.js";
import { SURE_WORD, type ParsedReceiptData, type RecognizedLine } from "../domain/receiptParser.js";

const amount = z.number().finite();
const answerSchema = z.object({
  title: z.string(),
  currency: z.string(),
  items: z.array(z.object({ name: z.string(), qty: z.number(), price: amount })),
  service: amount,
  tax: amount,
  discount: amount,
  total: amount,
});
type Answer = z.infer<typeof answerSchema>;

/** How much of the text can be trusted: the wrong alphabet gives few such letters. */
export function sureLetters(lines: RecognizedLine[], alphabet = /\p{L}/gu): number {
  return lines.reduce((sum, l) => sum + (l.sure >= SURE_WORD ? (l.text.match(alphabet)?.length ?? 0) : 0), 0);
}

/** Service, tax and discount as they were really counted: models confuse them, the printed total does not. */
export function settle(sum: number, extras: { service: number; tax: number; discount: number }, total: number) {
  const amounts = [extras.service, extras.tax, extras.discount].map(Math.abs) as [number, number, number];
  const printed = [1, 1, -1];
  let signs = printed;
  if (total > 0) {
    let fewest = Infinity;
    for (let code = 0; code < 27; code++) {
      const tried = [(code % 3) - 1, (Math.floor(code / 3) % 3) - 1, Math.floor(code / 9) - 1];
      const result = tried.reduce((all, sign, i) => all + sign * amounts[i]!, sum);
      const changes = tried.filter((sign, i) => sign !== printed[i]).length;
      if (Math.abs(result - total) < 0.06 && changes < fewest) {
        fewest = changes;
        signs = tried;
      }
    }
  }
  const part = (sign: number) =>
    Number(amounts.reduce((all, value, i) => all + (signs[i] === sign ? value : 0), 0).toFixed(2));
  return { added: part(1), taken: part(-1) };
}

function lineTotals(answer: Answer): number[] {
  const printed = answer.items.map((i) => i.price);
  const multiplied = answer.items.map((i) => i.price * i.qty);
  const fits = (prices: number[]) => {
    const sum = prices.reduce((a, b) => a + b, 0);
    const { added, taken } = settle(sum, answer, answer.total);
    return Math.abs(sum + added - taken - answer.total) < 0.06;
  };
  return answer.total > 0 && !fits(printed) && fits(multiplied) ? multiplied : printed;
}

/** `undefined` when the answer cannot be used; no items when the photo shows no receipt. */
export function receiptFromAnswer(raw: string, fallbackCurrency: string): ParsedReceiptData | undefined {
  let answer: Answer;
  try {
    answer = answerSchema.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
  const totals = lineTotals(answer);
  const items = answer.items.flatMap((item, i) => {
    const name = item.name.trim().slice(0, LIMITS.itemName);
    const total = Number(totals[i]!.toFixed(2));
    if (!name || total < 0) return [];
    const quantity = Math.min(Math.max(Math.round(item.qty), 1), LIMITS.qty);
    return [{ item_name: name, quantity, price: Number((total / quantity).toFixed(2)), line_total: total }];
  });
  const { added, taken } = settle(items.reduce((sum, i) => sum + i.line_total, 0), answer, answer.total);
  const currency = currencyCode.safeParse(answer.currency.trim().replace(/^NIS$/i, "ILS"));
  return {
    title: answer.title.trim().slice(0, LIMITS.title) || undefined,
    rawText: "",
    items: items.slice(0, LIMITS.items),
    taxAmount: 0,
    serviceCharge: added,
    discount: taken,
    ...(answer.total > 0 ? { total: answer.total } : {}),
    detectedCurrency: currency.success ? currency.data : fallbackCurrency,
    ocrEngine: "gemini",
  };
}
