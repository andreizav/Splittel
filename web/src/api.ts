import type { Bill, BillOp } from "../../src/core/bill.js";
import type { NewBill } from "../../src/core/schema.js";
import { boot } from "./boot.js";

export type Problem =
  | "offline"
  | "unreadable"
  | "too_many_requests"
  | "not_found"
  | "not_author"
  | "invalid"
  | "too_large"
  | "server";

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${boot.apiBase}/api${path}`, init);
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("offline");
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as { error?: Problem };
  if (!res.ok) throw new ApiError(res.status === 429 ? "too_many_requests" : (body.error ?? "server"));
  return body as T;
}

const json = (method: string, data: unknown, key?: string): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json", ...(key ? { "X-Bill-Key": key } : {}) },
  body: JSON.stringify(data),
});

export interface ReceiptMeta {
  scanId?: string;
  receiptDate?: string;
  receiptTime?: string;
  venueCity?: string;
  venueAddress?: string;
  ocrEngine?: "gemini" | "tesseract" | "manual";
}

export interface Scanned {
  title: string;
  currency: string;
  items: Array<{ name: string; qty: number; price: number }>;
  extra: number;
  total: number;
  rough: boolean;
  meta?: ReceiptMeta;
}

export const api = {
  scan: (photo: Blob, currency: string, signal: AbortSignal) =>
    call<Scanned>(`/receipts/scan?currency=${currency}`, {
      method: "POST",
      headers: { "Content-Type": photo.type || "image/jpeg" },
      body: photo,
      signal,
    }),
  create: (bill: NewBill) => call<{ bill: Bill; key: string }>("/bills", json("POST", bill)),
  get: (id: string) => call<{ bill: Bill }>(`/bills/${encodeURIComponent(id)}`),
  change: (id: string, op: BillOp, key?: string) =>
    call<{ bill: Bill }>(`/bills/${encodeURIComponent(id)}/ops`, json("POST", op, key)),
  remove: (id: string, key?: string) =>
    call<void>(`/bills/${encodeURIComponent(id)}`, json("DELETE", undefined, key)),
  qrUrl: (id: string) => `${boot.apiBase}/api/bills/${encodeURIComponent(id)}/qr.svg`,

  /** Changes made by friends. The browser reconnects by itself and gets the whole bill again. */
  watch(id: string, onBill: (bill: Bill | null) => void, onLink: (ok: boolean) => void): () => void {
    let source: EventSource | undefined;
    let timer: number | undefined;
    const open = () => {
      source = new EventSource(`${boot.apiBase}/api/bills/${encodeURIComponent(id)}/events`);
      source.onopen = () => onLink(true);
      source.onmessage = (e) => onBill((JSON.parse(e.data as string) as { bill: Bill | null }).bill);
      source.onerror = () => {
        onLink(false);
        // After an answer like 502 the browser gives up, so try again ourselves.
        if (source?.readyState === EventSource.CLOSED) {
          clearTimeout(timer);
          timer = window.setTimeout(open, 5000);
        }
      };
    };
    open();
    return () => {
      clearTimeout(timer);
      source?.close();
    };
  },
};
