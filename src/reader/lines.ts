import { LIMITS } from "../core/bill.js";
import { detectCurrency, type ParsedReceiptData, type RecognizedLine } from "../domain/receiptParser.js";
import { extractReceiptDateTime, settle, sureLetters } from "./receipt.js";

/** Without the model: "name quantity amount" lines as Tesseract sees them. */

const TOTAL = /סה["'״]?כ|לתשלום|итого|всего|к оплате|total|amount due|to pay/iu;
const SUBTOTAL = /sub.?total|подытог|сумма без|ביניים/iu;
const SERVICE = /שירות|טיפ|сервис|обслуж|чаев|service|gratuity|\btips?\b/iu;
const TAX = /מע["'״]?מ|ндс|(?<!\p{L})[tт][aа][xх](?!\p{L})|\bvat\b/iu;
const DISCOUNT = /הנחה|скидк|discount/iu;
const PAYMENT = /אשראי|מזומן|עודף|карт|наличн|сдача|visa|mastercard|\bcash\b|\bcard\b|\bchange\b/iu;

/** Numbers in the head of a receipt. With decimals it is a price, so a dish may have such a word. */
const HEAD =
  /חשבונית|הזמנה|שולחן|קבלה|סועדים|מלצר|טל\b|טל\.|ח\.?פ|чек|стол|сч[её]т|гост|заказ|тел\.|инн|кассир|№|\b(?:table|order|invoice|receipt|check|bill|guests?|covers|tel|phone|server)\b/iu;

const AMOUNT = /^-?\d{1,6}(?:[.,]\d{1,2})?-?$/;
const CURRENCY = /^(?:[₪$€₽£₾₺]|ש["'״]?ח|nis|ils|usd|eur|rub|руб\.?|р\.?)$/iu;

function parseLine(text: string): { name: string; qty: number; amount: number } | undefined {
  const words = text.replace(/([₪$€₽£])/g, " $1 ").trim().split(/\s+/).filter((w) => !CURRENCY.test(w));
  const last = words.pop();
  if (!last || !AMOUNT.test(last)) return undefined;
  const amount = Math.abs(Number(last.replace(",", ".").replace(/-$/, "")));
  let qty = 1;
  const count = (word: string | undefined) => Number(/^[xх×]?(\d{1,2})[xх×]?$/iu.exec(word ?? "")?.[1] ?? 0);
  if (count(words.at(-1)) && words.length > 1) qty = count(words.pop());
  else if (count(words[0]) && words.length > 1) qty = count(words.shift());
  const name = words.join(" ").replace(/^[^\p{L}\d]+|[\s.,:;|–-]+$/gu, "");
  return /\p{L}{2}/u.test(name) ? { name, qty, amount } : undefined;
}

export function receiptFromLines(lines: RecognizedLine[], fallbackCurrency: string): ParsedReceiptData | undefined {
  const items: Array<{ item_name: string; quantity: number; price: number; line_total: number }> = [];
  const extras = { service: 0, tax: 0, discount: 0 };
  let total = 0;
  for (const { text } of lines) {
    const line = parseLine(text);
    if (!line || SUBTOTAL.test(text) || PAYMENT.test(text)) continue;
    if (HEAD.test(text) && !/\d[.,]\d{2}(?!\d)/.test(text)) continue;
    if (TOTAL.test(text)) {
      total = line.amount;
      break;
    }
    if (DISCOUNT.test(text)) extras.discount = line.amount;
    else if (SERVICE.test(text)) extras.service = line.amount;
    else if (TAX.test(text)) extras.tax = line.amount;
    else {
      items.push({
        item_name: line.name.slice(0, LIMITS.itemName),
        quantity: line.qty,
        price: Number((line.amount / line.qty).toFixed(2)),
        line_total: line.amount,
      });
    }
  }
  if (items.length === 0) return undefined;
  const { added, taken } = settle(items.reduce((sum, i) => sum + i.line_total, 0), extras, total);
  const first = lines.find((l) => /\p{L}{2}/u.test(l.text) && l.sure >= 60)?.text ?? "";
  const rawText = lines.map((l) => l.text).join("\n");
  const { receiptDate, receiptTime } = extractReceiptDateTime(rawText);
  return {
    ...(parseLine(first) ? {} : { title: first.slice(0, LIMITS.title) }),
    rawText,
    items: items.slice(0, LIMITS.items),
    taxAmount: 0,
    serviceCharge: added,
    discount: taken,
    ...(total > 0 ? { total } : {}),
    ...(receiptDate ? { receiptDate } : {}),
    ...(receiptTime ? { receiptTime } : {}),
    detectedCurrency: detectCurrency(rawText, fallbackCurrency),
    ocrEngine: "tesseract",
  };
}

/** The same receipt recognized with two alphabets: a matching total decides, then dishes, then sure letters. */
export function betterReceipt(readings: RecognizedLine[][], fallbackCurrency: string): ParsedReceiptData | undefined {
  const rated = readings.flatMap((lines) => {
    const receipt = receiptFromLines(lines, fallbackCurrency);
    if (!receipt) return [];
    const sum = receipt.items.reduce((all, i) => all + (i.line_total ?? 0), 0);
    const counted = sum + (receipt.serviceCharge ?? 0) - (receipt.discount ?? 0);
    const fits = Math.abs(counted - (receipt.total ?? 0)) < 0.06;
    return [{ receipt, rate: (fits ? 1000 : 0) + receipt.items.length * 20 + sureLetters(lines) }];
  });
  return rated.sort((a, b) => b.rate - a.rate)[0]?.receipt;
}
