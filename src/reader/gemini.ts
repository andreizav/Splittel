/** Cheap models that read photos; the second one only when the first is retired or busy. */
export const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

const PROMPT = `Read this restaurant receipt from the photo.
- items: every ordered dish or drink once, in the order of the receipt. name exactly as printed, in its own language, not translated. qty is the printed quantity, otherwise 1. price is the amount of the whole line, not of one unit.
- service: service charge or tip printed on the receipt; tax: only tax added on top of the prices (Israeli and European VAT is included: 0); discount: a positive number, only when the receipt prints a discount; total: the final sum to pay. Use 0 when something is not printed.
- currency: ISO code. title: the name of the restaurant.
- date: "YYYY-MM-DD" date printed on the receipt, or "" if not printed.
- time: "HH:MM" 24-hour time printed on the receipt, or "" if not printed.
- city: city or town of the restaurant printed on the receipt, or "" if not printed.
- address: street address or branch of the restaurant printed on the receipt (no phone numbers, emails or tax IDs; never the address of a customer or of a delivery), or "" if not printed.
- Never invent a line or field. Skip card numbers, phone numbers, emails, cashier names and tax IDs. If the photo shows no receipt, return an empty items list.`;

const NUMBER = { type: "NUMBER" };
const TEXT = { type: "STRING" };
const object = (properties: Record<string, unknown>) => ({
  type: "OBJECT",
  properties,
  required: Object.keys(properties),
});
const SCHEMA = object({
  title: TEXT,
  currency: TEXT,
  date: TEXT,
  time: TEXT,
  city: TEXT,
  address: TEXT,
  items: { type: "ARRAY", items: object({ name: TEXT, qty: { type: "INTEGER" }, price: NUMBER }) },
  service: NUMBER,
  tax: NUMBER,
  discount: NUMBER,
  total: NUMBER,
});

const PATIENCE_MS = 20_000;
/** After "quota exceeded" more requests only waste the quota. */
const REST_MS = 5 * 60_000;

/** `allowed` is asked before every single request, so a retry counts too. */
export class GeminiReader {
  private model = 0;
  private restUntil = 0;

  constructor(
    private readonly key: string,
    private readonly allowed: (address: string) => Promise<boolean>,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  /** The JSON text of the answer, `undefined` when Gemini must not or cannot read the photo. */
  async read(photo: Buffer, address: string, signal?: AbortSignal): Promise<string | undefined> {
    if (!this.key || Date.now() < this.restUntil) return undefined;
    const patience = AbortSignal.timeout(PATIENCE_MS);
    const stop = signal ? AbortSignal.any([signal, patience]) : patience;
    for (let attempt = 0; attempt < GEMINI_MODELS.length; attempt++) {
      if (stop.aborted || !(await this.allowed(address))) return undefined;
      const model = GEMINI_MODELS[this.model]!;
      try {
        const res = await this.fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": this.key },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [{ text: PROMPT }, { inlineData: { mimeType: "image/jpeg", data: photo.toString("base64") } }],
                },
              ],
              generationConfig: {
                temperature: 0,
                responseMimeType: "application/json",
                responseSchema: SCHEMA,
                maxOutputTokens: 4096,
              },
            }),
            signal: stop,
          }
        );
        if (res.ok) {
          const body = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          return body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || undefined;
        }
        console.warn(`[@Splittel] Gemini ${model} answered ${res.status}`);
        if (res.status === 429 || res.status === 402) {
          this.restUntil = Date.now() + REST_MS;
          return undefined;
        }
        if (res.status !== 404 && res.status < 500) return undefined;
        this.model = (this.model + 1) % GEMINI_MODELS.length;
      } catch (error) {
        console.warn(`[@Splittel] Gemini ${model} failed: ${(error as Error).name}`);
        return undefined;
      }
    }
    return undefined;
  }
}
