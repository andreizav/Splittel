import type { TargetedEvent } from "preact";
import { useRef, useState } from "preact/hooks";
import { LIMITS, type Bill, type BillEdit } from "../../src/core/bill.js";
import { api, ApiError, type ReceiptMeta } from "./api.js";
import { currencyName, CURRENCIES, formatMoney, fromInput, rescale, toInput } from "./money.js";
import { phone } from "./phone.js";
import { Icon, Sheet, Stepper, useApp } from "./ui.js";

export interface DraftItem {
  id?: string;
  name: string;
  qty: number;
  /** The whole line, in minor units. */
  price: number;
}

export interface Draft {
  title: string;
  currency: string;
  items: DraftItem[];
  extra: number;
  /** Total printed on the receipt, 0 when unknown. */
  paper: number;
  /** Read without the model, so the lines need a careful look. */
  rough?: boolean;
  /** Public receipt metadata captured during scan to keep the price catalog up to date. */
  meta?: ReceiptMeta;
  seats: number;
  tipPercent: number;
}

export const emptyDraft = (): Draft => ({
  title: "",
  currency: phone.currency(),
  items: [],
  extra: 0,
  paper: 0,
  seats: 2,
  tipPercent: 10,
});

const TIPS = [0, 10, 12, 15];

/** "Check the receipt": a new bill, or the existing one when `bill` is given. */
export function Review(props: { bill?: Bill; onSave?: (edit: BillEdit) => void; onClose?: () => void }) {
  const { t, lang, say, go } = useApp();
  const editing = props.bill;
  const [draft, setDraft] = useState<Draft>(() =>
    editing
      ? { ...editing, items: editing.items.map(({ id, name, qty, price }) => ({ id, name, qty, price })), paper: 0 }
      : (phone.draft() ?? emptyDraft())
  );
  const [name, setName] = useState(phone.name());
  const [open, setOpen] = useState<number | "new" | "extra" | "currency">();
  const [ownTip, setOwnTip] = useState(!TIPS.includes(draft.tipPercent));
  const [missing, setMissing] = useState<"name" | "dish">();
  const [busy, setBusy] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);

  /** Saved at once: a call or the "back" gesture must not lose the last correction. */
  const change = (part: Partial<Draft>) =>
    setDraft((d) => {
      const next = { ...d, ...part };
      if (!editing) phone.setDraft(next);
      return next;
    });

  const money = (n: number) => formatMoney(n, draft.currency, lang);
  const food = draft.items.reduce((sum, i) => sum + i.price, 0);
  const tip = Math.round((food * draft.tipPercent) / 100);
  const total = food + draft.extra + tip;
  const onPaper = food + draft.extra;
  // Some receipts print the total after rounding, so a difference below one unit is fine.
  const mismatch = draft.paper > 0 && Math.abs(draft.paper - onPaper) >= rescale(100, "ILS", draft.currency);

  const back = () => {
    if (props.onClose) props.onClose();
    else go({ name: "home" });
  };

  const done = async () => {
    if (draft.items.length === 0) {
      setMissing("dish");
      setOpen("new");
      return;
    }
    if (editing) {
      props.onSave!({
        title: draft.title.trim(),
        currency: draft.currency,
        items: draft.items,
        seats: Math.max(draft.seats, editing.people.length),
        tipPercent: draft.tipPercent,
        extra: draft.extra,
      });
      return;
    }
    const author = name.trim();
    if (!author) {
      setMissing("name");
      nameField.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const { bill, key } = await api.create({
        title: draft.title.trim(),
        currency: draft.currency,
        items: draft.items,
        seats: draft.seats,
        tipPercent: draft.tipPercent,
        extra: draft.extra,
        splitRest: false,
        author,
        lang,
        ...(draft.meta ? { meta: draft.meta } : {}),
      });
      phone.setName(author);
      phone.setCurrency(bill.currency);
      phone.remember({ bill, key, me: bill.people[0], openedAt: Date.now() });
      phone.setDraft(undefined);
      go({ name: "bill", id: bill.id }, true);
    } catch (error) {
      setBusy(false);
      const problem = error instanceof ApiError ? error.problem : "server";
      say(problem === "offline" ? t.offline : problem === "too_many_requests" ? t.tooManyHint : t.failed);
    }
  };

  const saveItem = (at: number | "new", item: DraftItem | null) => {
    const items = [...draft.items];
    if (at === "new") items.push(item!);
    else if (item) items[at] = item;
    else items.splice(at, 1);
    change({ items });
    setMissing(undefined);
    setOpen(undefined);
  };

  return (
    <div class="page review">
      <header class="bar">
        <button type="button" class="round" aria-label={t.back} onClick={back}>
          <Icon name="back" />
        </button>
        <h1>{editing ? t.editBill : t.check}</h1>
        <button type="button" class="round text" aria-label={t.currency} onClick={() => setOpen("currency")}>
          {sign(draft.currency, lang)}
        </button>
      </header>

      <main>
        <section class="receipt">
          <input
            class="title"
            value={draft.title}
            maxLength={LIMITS.title}
            placeholder={t.place}
            aria-label={t.place}
            dir="auto"
            onInput={(e) => change({ title: e.currentTarget.value })}
          />
          <ul>
            {draft.items.map((item, i) => (
              <li key={i}>
                <button type="button" class="row line" onClick={() => setOpen(i)}>
                  <span class="grow">
                    <bdi>{item.name}</bdi>
                    {item.qty > 1 && <small> × {item.qty}</small>}
                  </span>
                  <span class="price">{money(item.price)}</span>
                  <Icon name="edit" size={18} />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" class="row add" onClick={() => setOpen("new")}>
            <Icon name="plus" size={20} />
            {draft.items.length === 0 ? t.noDishes : t.addDish}
          </button>
          {draft.extra !== 0 ? (
            <button type="button" class="row line" onClick={() => setOpen("extra")}>
              <span class="grow">{draft.extra > 0 ? t.service : t.discount}</span>
              <span class="price">{money(draft.extra)}</span>
              <Icon name="edit" size={18} />
            </button>
          ) : (
            draft.items.length > 0 && (
              <button type="button" class="row add" onClick={() => setOpen("extra")}>
                <Icon name="plus" size={20} />
                {t.addExtra}
              </button>
            )
          )}
          {draft.rough && (
            <p class="warning" role="status">
              <Icon name="warn" size={20} />
              <span>{t.rough}</span>
            </p>
          )}
          {mismatch && (
            <p class="warning" role="status">
              <Icon name="warn" size={20} />
              <span>{t.mismatch(money(draft.paper), money(onPaper))}</span>
            </p>
          )}
        </section>

        <section>
          <h2 id="seats">{t.howMany}</h2>
          <div class="numbers" role="group" aria-labelledby="seats">
            {Array.from({ length: Math.max(10, draft.seats) }, (_, i) => i + 1).map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={draft.seats === n}
                disabled={Boolean(editing && n < editing.people.length)}
                onClick={() => change({ seats: n })}
              >
                {n}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h2 id="tip">{t.tip}</h2>
          <div class="segments" role="group" aria-labelledby="tip">
            {TIPS.map((p) => (
              <button
                type="button"
                key={p}
                aria-pressed={!ownTip && draft.tipPercent === p}
                onClick={() => {
                  setOwnTip(false);
                  change({ tipPercent: p });
                }}
              >
                {p === 0 ? t.noTip : `${p}%`}
              </button>
            ))}
            <button type="button" aria-pressed={ownTip} onClick={() => setOwnTip(true)}>
              {t.other}
            </button>
          </div>
          {ownTip && (
            <label class="field inline">
              <span>{t.tip}, %</span>
              <NumberInput
                value={String(draft.tipPercent)}
                onValue={(text) => {
                  const n = Number(text.replace(",", "."));
                  if (n >= 0 && n <= 100) change({ tipPercent: n });
                }}
              />
            </label>
          )}
        </section>

        {!editing && (
          <section>
            <label class="field">
              <span>{t.yourName}</span>
              <input
                ref={nameField}
                value={name}
                maxLength={LIMITS.personName}
                autocomplete="given-name"
                enterkeyhint="done"
                dir="auto"
                aria-invalid={missing === "name"}
                aria-describedby="name-hint"
                onInput={(e) => {
                  setName(e.currentTarget.value);
                  setMissing(undefined);
                }}
              />
              <small id="name-hint" class={missing === "name" ? "error" : ""} role={missing === "name" ? "alert" : undefined}>
                {missing === "name" ? t.needName : t.yourNameHint}
              </small>
            </label>
          </section>
        )}
      </main>

      <footer class="dock">
        <div class="sum">
          <small>{t.total}</small>
          <strong>{money(total)}</strong>
          {draft.seats > 1 && total > 0 && <small>{t.perPerson(money(Math.round(total / draft.seats)))}</small>}
        </div>
        <button type="button" class="button primary" disabled={busy} onClick={done}>
          {editing ? t.save : t.create}
        </button>
      </footer>

      {(open === "new" || typeof open === "number") && (
        <ItemSheet
          item={open === "new" ? undefined : draft.items[open]}
          currency={draft.currency}
          hint={missing === "dish" ? t.needDish : undefined}
          onSave={(item) => saveItem(open, item)}
          onDelete={open === "new" ? undefined : () => saveItem(open, null)}
          onClose={() => setOpen(undefined)}
        />
      )}
      {open === "extra" && (
        <ExtraSheet
          value={draft.extra}
          currency={draft.currency}
          onSave={(extra) => {
            change({ extra: Math.max(extra, -food) });
            setOpen(undefined);
          }}
          onClose={() => setOpen(undefined)}
        />
      )}
      {open === "currency" && (
        <CurrencySheet
          value={draft.currency}
          onPick={(to) => {
            const convert = (n: number) => rescale(n, draft.currency, to);
            change({
              currency: to,
              items: draft.items.map((i) => ({ ...i, price: convert(i.price) })),
              extra: convert(draft.extra),
              paper: convert(draft.paper),
            });
            setOpen(undefined);
          }}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}

function sign(currency: string, lang: "en" | "he" | "ru"): string {
  return formatMoney(0, currency, lang).replace(/[\d\s.,\u200e\u200f]/g, "") || currency;
}

/** Keeps what the person types ("12,"), and reports it as text. */
function NumberInput(props: {
  value: string;
  onValue: (text: string) => void;
  autofocus?: boolean;
  invalid?: boolean;
}) {
  const [text, setText] = useState(props.value);
  return (
    <input
      value={text}
      inputMode="decimal"
      enterkeyhint="done"
      dir="ltr"
      autoFocus={props.autofocus}
      aria-invalid={props.invalid}
      onFocus={(e) => e.currentTarget.select()}
      onInput={(e) => {
        setText(e.currentTarget.value);
        props.onValue(e.currentTarget.value);
      }}
    />
  );
}

function ItemSheet(props: {
  item?: DraftItem;
  currency: string;
  hint?: string;
  onSave: (item: DraftItem) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const { t } = useApp();
  const [name, setName] = useState(props.item?.name ?? "");
  const [qty, setQty] = useState(props.item?.qty ?? 1);
  const [price, setPrice] = useState(props.item ? toInput(props.item.price, props.currency) : "");
  const [tried, setTried] = useState(false);
  const minor = fromInput(price, props.currency);
  const badPrice = minor === null || minor > LIMITS.money;

  const save = (e: TargetedEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTried(true);
    if (badPrice) return;
    props.onSave({ ...props.item, name: name.trim() || t.dish, qty, price: minor });
  };
  return (
    <Sheet title={props.item ? t.dish : t.newDish} onClose={props.onClose}>
      <form onSubmit={save} noValidate>
        {props.hint && <p class="note">{props.hint}</p>}
        <label class="field">
          <span>{t.dishName}</span>
          <input
            value={name}
            maxLength={LIMITS.itemName}
            dir="auto"
            enterkeyhint="next"
            autoFocus={!props.item}
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>{t.linePrice}</span>
          <NumberInput value={price} onValue={setPrice} invalid={tried && badPrice} />
        </label>
        <div class="field inline">
          <span>{t.quantity}</span>
          <Stepper value={qty} min={1} max={LIMITS.qty} onChange={setQty} label={t.quantity} />
        </div>
        <div class="buttons">
          {props.onDelete && (
            <button type="button" class="button danger" onClick={props.onDelete}>
              {t.delete}
            </button>
          )}
          <button type="submit" class="button primary">
            {props.item ? t.save : t.add}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function ExtraSheet(props: {
  value: number;
  currency: string;
  onSave: (extra: number) => void;
  onClose: () => void;
}) {
  const { t } = useApp();
  const [minus, setMinus] = useState(props.value < 0);
  const [text, setText] = useState(props.value ? toInput(Math.abs(props.value), props.currency) : "");
  return (
    <Sheet title={t.addExtra} onClose={props.onClose}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const n = fromInput(text, props.currency) ?? 0;
          props.onSave(minus ? -n : n);
        }}
      >
        <div class="segments" role="group">
          <button type="button" aria-pressed={!minus} onClick={() => setMinus(false)}>
            {t.service}
          </button>
          <button type="button" aria-pressed={minus} onClick={() => setMinus(true)}>
            {t.discount}
          </button>
        </div>
        <label class="field">
          <span>{t.amount}</span>
          <NumberInput value={text} onValue={setText} autofocus />
        </label>
        <button type="submit" class="button primary">
          {t.save}
        </button>
      </form>
    </Sheet>
  );
}

function CurrencySheet(props: { value: string; onPick: (code: string) => void; onClose: () => void }) {
  const { t, lang } = useApp();
  const codes = CURRENCIES.includes(props.value) ? CURRENCIES : [props.value, ...CURRENCIES];
  return (
    <Sheet title={t.currency} onClose={props.onClose}>
      <ul class="options">
        {codes.map((code) => (
          <li key={code}>
            <button type="button" class="menu-item" aria-pressed={code === props.value} onClick={() => props.onPick(code)}>
              <span class="grow">{currencyName(code, lang)}</span>
              <small>{code}</small>
              {code === props.value && <Icon name="check" size={20} />}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
