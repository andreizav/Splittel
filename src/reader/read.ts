import {
  recognizeLines,
  recognizeReceiptImage,
  type ParsedReceiptData,
} from "../domain/receiptParser.js";
import type { ReaderDesk } from "./desk.js";
import { betterReceipt } from "./lines.js";
import { preparePhoto } from "./photo.js";
import { hebrewLines, modelRequest, receiptFromAnswer } from "./receipt.js";

/** A long receipt takes the model about half a minute, the first one after a pause a bit more. */
const PATIENCE_MS = 75_000;

/**
 * Reads a receipt with the model at home. When it is off, the text recognition on this server
 * alone has to do. The photo is only in memory, and only until the answer is there.
 */
export async function readReceipt(
  photo: Buffer,
  currency: string,
  desk: ReaderDesk,
  signal?: AbortSignal
): Promise<ParsedReceiptData> {
  const paper = await preparePhoto(photo).catch(() => undefined);
  if (!paper) return { rawText: "", items: [], taxAmount: 0, ocrFailed: true };
  const recognized = await recognizeLines(paper, "heb+eng").catch(() => []);
  if (desk.online) {
    const lines = hebrewLines(recognized);
    const answer = await desk.ask(modelRequest(paper, lines), PATIENCE_MS, signal);
    const receipt = answer && receiptFromAnswer(answer, lines, currency);
    if (receipt) return receipt;
  }
  const other = hebrewLines(recognized).length > 0 ? [] : await recognizeLines(paper, "rus+eng").catch(() => []);
  return betterReceipt([recognized, other], currency) ?? recognizeReceiptImage(paper, { currencyHint: currency });
}
