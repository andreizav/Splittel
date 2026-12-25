import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

/** How far the clocks of the two computers may differ. */
const CLOCK_MS = 60_000;

/** The same text is signed in `home/reader.mjs`. */
function signedText(time: string, method: string, path: string, body: string): Buffer {
  return Buffer.from([time, method, path, createHash("sha256").update(body).digest("hex")].join("\n"));
}

export function readerKey(base64: string): KeyObject {
  return createPublicKey({ key: Buffer.from(base64, "base64"), format: "der", type: "spki" });
}

/** Only the program that has the private key may see photos and answer. `header`: `Reader <time>.<signature>`. */
export function isReader(
  key: KeyObject,
  header: string | undefined,
  request: { method: string; path: string; body: string }
): boolean {
  const [, time, signature] = /^Reader (\d{13})\.([\w-]{86})$/.exec(header ?? "") ?? [];
  if (!time || !signature || Math.abs(Date.now() - Number(time)) > CLOCK_MS) return false;
  const text = signedText(time, request.method, request.path, request.body);
  return verify(null, text, key, Buffer.from(signature, "base64url"));
}
