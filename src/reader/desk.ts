import { randomUUID } from "node:crypto";

/** What the program at home passes on to its model, in the form of an OpenAI chat request. */
export interface ModelRequest {
  messages: unknown[];
  response_format: unknown;
  max_tokens: number;
  temperature: number;
  reasoning_effort: "none";
}

export interface Job {
  id: string;
  request: ModelRequest;
}

type Finish = (answer?: string) => void;

/** The program asks again right after an empty answer, so a longer silence means it is off. */
const HOLD_MS = 20_000;
const SILENCE_MS = 35_000;
const MAX_QUEUE = 4;
/** A free program takes a photo at once. Nobody came: it has just been switched off. */
const PICK_UP_MS = 6_000;
/** After an answer that came too late the next guests do not wait: a laptop on battery can be ten times slower. */
const REST_MS = 10 * 60_000;

/**
 * Where photos wait for the model. The model runs on a computer at home that nobody can call from
 * outside, so the program there asks for work itself. Everything stays in memory.
 */
export class ReaderDesk {
  private readonly queue: Job[] = [];
  private readonly open = new Map<string, Finish>();
  private readonly waiting = new Set<(job?: Job) => void>();
  private readonly working = new Set<string>();
  private lastSeen = 0;
  private restUntil = 0;

  constructor(
    private readonly holdMs = HOLD_MS,
    private readonly pickUpMs = PICK_UP_MS
  ) {}

  get online(): boolean {
    if (Date.now() < this.restUntil) return false;
    return this.waiting.size > 0 || this.working.size > 0 || Date.now() - this.lastSeen < SILENCE_MS;
  }

  /** The answer of the model, or `undefined` when it is off, busy or too slow. */
  ask(request: ModelRequest, timeoutMs: number, signal?: AbortSignal): Promise<string | undefined> {
    if (!this.online || this.queue.length >= MAX_QUEUE || signal?.aborted) return Promise.resolve(undefined);
    const job = { id: randomUUID(), request };
    return new Promise((resolve) => {
      const giveUp = () => finish();
      const finish: Finish = (answer) => {
        clearTimeout(timer);
        clearTimeout(pickUp);
        signal?.removeEventListener("abort", giveUp);
        this.open.delete(job.id);
        this.working.delete(job.id);
        const at = this.queue.indexOf(job);
        if (at >= 0) this.queue.splice(at, 1);
        resolve(answer);
      };
      const timer = setTimeout(() => {
        if (this.working.has(job.id)) this.restUntil = Date.now() + REST_MS;
        finish();
      }, timeoutMs);
      const pickUp = setTimeout(() => {
        if (this.working.size === 0) finish();
      }, this.pickUpMs);
      signal?.addEventListener("abort", giveUp, { once: true });
      this.open.set(job.id, finish);
      this.queue.push(job);
      this.waiting.values().next().value?.(this.take());
    });
  }

  /** The next photo, or `undefined` after a while without one. */
  next(signal?: AbortSignal): Promise<Job | undefined> {
    this.lastSeen = Date.now();
    const job = this.take();
    if (job || signal?.aborted) return Promise.resolve(job);
    return new Promise((resolve) => {
      const giveUp = () => finish();
      const finish = (found?: Job) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", giveUp);
        this.waiting.delete(finish);
        this.lastSeen = Date.now();
        resolve(found);
      };
      const timer = setTimeout(giveUp, this.holdMs);
      signal?.addEventListener("abort", giveUp, { once: true });
      this.waiting.add(finish);
    });
  }

  /** `false` when nobody waits for this answer any more. */
  finish(id: string, answer?: string): boolean {
    this.lastSeen = Date.now();
    const finish = this.open.get(id);
    finish?.(answer);
    return Boolean(finish);
  }

  close(): void {
    for (const finish of [...this.open.values()]) finish();
    for (const release of [...this.waiting]) release();
  }

  private take(): Job | undefined {
    const job = this.queue.shift();
    if (job) this.working.add(job.id);
    return job;
  }
}
