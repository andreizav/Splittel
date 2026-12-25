import { z } from "zod";
import { LIMITS } from "./bill.js";

/** Input checks for everything that comes from outside. */

const text = (max: number) => z.string().trim().min(1).max(max);
const money = z.number().int().min(0).max(LIMITS.money);
export const currencyCode = z
  .string()
  .regex(/^[A-Za-z]{3}$/)
  .transform((c) => c.toUpperCase());

const item = z.object({
  id: z.string().max(12).optional(),
  name: text(LIMITS.itemName),
  qty: z.number().int().min(1).max(LIMITS.qty),
  price: money,
});

const shared = {
  title: z.string().trim().max(LIMITS.title),
  currency: currencyCode,
  items: z.array(item).min(1).max(LIMITS.items),
  seats: z.number().int().min(1).max(LIMITS.people),
  tipPercent: z.number().min(0).max(100),
  extra: z.number().int().min(-LIMITS.money).max(LIMITS.money),
  splitRest: z.boolean(),
};

export const receiptMetaSchema = z.strictObject({
  scanId: z.string().uuid().optional(),
  receiptDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  receiptTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  venueCity: z.string().trim().max(80).optional(),
  venueAddress: z.string().trim().max(140).optional(),
  ocrEngine: z.enum(["gemini", "tesseract", "manual"]).optional(),
});
export type ReceiptMetaInput = z.infer<typeof receiptMetaSchema>;

export const newBillSchema = z
  .strictObject({
    ...shared,
    author: z.string().trim().max(LIMITS.personName),
    lang: z.enum(["en", "he", "ru"]).optional(),
    meta: receiptMetaSchema.optional(),
  })
  .refine((b) => b.items.reduce((a, i) => a + i.price, 0) + b.extra >= 0, "negative_total");
export type NewBill = z.infer<typeof newBillSchema>;

const person = text(LIMITS.personName);

export const billOpSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("join"), name: person }),
  z.strictObject({ type: z.literal("rename"), name: person, to: person }),
  z.strictObject({ type: z.literal("leave"), name: person }),
  z.strictObject({
    type: z.literal("claim"),
    item: z.string().max(12),
    name: person,
    units: z.number().int().min(0).max(LIMITS.qty),
  }),
  z.strictObject({ type: z.literal("edit"), edit: z.strictObject(shared).partial() }),
]);
