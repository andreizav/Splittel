import express, { Router, type NextFunction, type Request, type Response } from "express";
import { isReader, readerKey } from "./access.js";
import type { ReaderDesk } from "./desk.js";

/** For the program at home (`home/reader.mjs`): take a photo, bring the answer. */
export function createReaderRouter(desk: ReaderDesk, publicKey: string): Router {
  const key = readerKey(publicKey);
  const router = Router();
  router.use(express.text({ type: "text/plain", limit: "200kb" }));
  router.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store");
    const body = typeof req.body === "string" ? req.body : "";
    const known = isReader(key, req.headers.authorization, { method: req.method, path: req.originalUrl, body });
    if (known) next();
    else res.status(401).json({ error: "not_reader" });
  });

  router.get("/next", async (_req, res) => {
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    const job = await desk.next(gone.signal);
    if (gone.signal.aborted) {
      if (job) desk.finish(job.id);
      return;
    }
    if (job) res.json(job);
    else res.status(204).end();
  });

  /** An empty answer means that the model failed: the phone should not wait any longer. */
  router.post("/jobs/:id", (req, res) => {
    const answer = typeof req.body === "string" && req.body ? req.body : undefined;
    res.status(desk.finish(req.params.id, answer) ? 204 : 410).end();
  });

  return router;
}
