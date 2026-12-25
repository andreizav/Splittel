import { recognizeLines, recognizeReceiptImage, type ParsedReceiptData } from "../domain/receiptParser.js";
import type { GeminiReader } from "./gemini.js";
import { betterReceipt } from "./lines.js";
import { preparePhoto } from "./photo.js";
import { receiptFromAnswer, sureLetters } from "./receipt.js";

/**
 * Reads a receipt with Gemini. When it is off, busy or its limit is used up, the text recognition on
 * this server alone has to do. The photo is only in memory, and only until the answer is there.
 */
export async function readReceipt(
  photo: Buffer,
  currency: string,
  gemini: GeminiReader,
  address: string,
  signal?: AbortSignal
): Promise<ParsedReceiptData> {
  const paper = await preparePhoto(photo).catch(() => undefined);
  if (!paper) return { rawText: "", items: [], taxAmount: 0, ocrFailed: true };
  const answer = await gemini.read(paper, address, signal);
  const receipt = answer && receiptFromAnswer(answer, currency);
  if (receipt) return receipt;
  const recognized = await recognizeLines(paper, "heb+eng").catch(() => []);
  const isHebrew = sureLetters(recognized, /[א-ת]/gu) >= 8;
  const other = isHebrew ? [] : await recognizeLines(paper, "rus+eng").catch(() => []);
  return betterReceipt([recognized, other], currency) ?? recognizeReceiptImage(paper, { currencyHint: currency });
}
