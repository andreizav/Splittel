import { useEffect, useRef, useState } from "preact/hooks";
import { applyOp, type Bill, type BillOp } from "../../src/core/bill.js";
import { api, ApiError, type Problem } from "./api.js";

export interface LiveBill {
  /** `undefined` while loading, `null` when the bill does not exist (any more). */
  bill: Bill | null | undefined;
  online: boolean;
  change: (op: BillOp) => void;
}

/**
 * One bill, shared by several phones. A tap shows at once, goes to the server in order, and is
 * taken back when the server did not accept it.
 */
export function useLiveBill(
  id: string,
  start: Bill | undefined,
  key: string | undefined,
  onProblem: (problem: Problem) => void
): LiveBill {
  const [server, setServer] = useState<Bill | null | undefined>(start);
  const [waiting, setWaiting] = useState<BillOp[]>([]);
  const [online, setOnline] = useState(true);
  const queue = useRef<BillOp[]>([]);
  const sending = useRef(false);

  const accept = (next: Bill | null) =>
    setServer((now) => (next && now && now.rev > next.rev ? now : next));

  const load = () =>
    api
      .get(id)
      .then(({ bill }) => {
        setOnline(true);
        accept(bill);
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.problem === "not_found") setServer(null);
        else setOnline(false);
      });

  const gone = server === null;
  useEffect(() => {
    if (gone) return;
    if (!start) void load();
    const stop = api.watch(id, accept, (ok) => {
      setOnline(ok);
      // A closed stream may mean "deleted" as well as "no network": ask.
      if (!ok) void load();
    });
    const wake = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", wake);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [id, gone]);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    while (queue.current.length > 0) {
      const op = queue.current[0]!;
      try {
        accept((await api.change(id, op, key)).bill);
      } catch (error) {
        const problem = error instanceof ApiError ? error.problem : "server";
        if (problem === "not_found") setServer(null);
        else onProblem(problem);
        // Later taps were made on top of this one.
        if (problem === "offline") queue.current.splice(1);
      }
      queue.current.shift();
      setWaiting([...queue.current]);
    }
    sending.current = false;
  };

  return {
    bill: server && waiting.reduce((b, op) => applyOp(b, op) ?? b, server),
    online,
    change(op) {
      queue.current.push(op);
      setWaiting([...queue.current]);
      void send();
    },
  };
}
