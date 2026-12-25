import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import {
  claimedUnits,
  cleanName,
  computeSplit,
  freeUnits,
  LIMITS,
  sameName,
  type Bill,
  type BillItem,
  type BillOp,
  type PersonShare,
  type Split,
} from "../../src/core/bill.js";
import { LANGUAGES } from "../../src/web/language.js";
import { api, ApiError } from "./api.js";
import { billCapabilities } from "./billRole.js";
import { billUrl, boot } from "./boot.js";
import { Logo } from "./Home.js";
import { useLiveBill } from "./live.js";
import { formatMoney } from "./money.js";
import { phone } from "./phone.js";
import { Review } from "./Review.js";
import { copyText, invitation, summary, whatsappHref } from "./share.js";
import { Avatar, Icon, MenuItem, Sheet, Stepper, useApp, WhatsAppIcon } from "./ui.js";

const LANGUAGE_NAMES = { en: "English", he: "עברית", ru: "Русский" } as const;

type Open = "who" | "menu" | "qr" | "friend" | "rename" | "delete" | { person: string };

export function BillScreen({ id }: { id: string }) {
  const { t, lang, setLang, say, go } = useApp();
  const [known] = useState(() => phone.bill(id));
  const [me, setMe] = useState(known?.me);
  const [who, setWho] = useState(known?.me);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<Open | undefined>(known?.me || boot.inChat ? undefined : "who");
  const key = known?.key;

  const start = boot.bill?.id === id ? boot.bill : known?.bill;
  const { bill, online, change } = useLiveBill(id, start, key, (problem) =>
    say(problem === "offline" ? t.notSaved : problem === "too_many_requests" ? t.tooManyHint : t.failed)
  );

  useEffect(() => {
    if (bill) phone.remember({ bill, key, me, openedAt: known?.openedAt ?? Date.now() });
    if (bill === null) phone.forget(id);
    if (bill?.title) document.title = `${bill.title} · Splittel`;
  }, [bill, me]);

  if (bill === null) return <Missing deleted={Boolean(start)} />;
  if (!bill) return <div class="page scan" role="status" aria-busy="true" />;
  if (editing) {
    return (
      <Review
        bill={bill}
        onSave={(edit) => {
          change({ type: "edit", edit });
          setEditing(false);
        }}
        onClose={() => setEditing(false)}
      />
    );
  }

  const split = computeSplit(bill);
  const money = (n: number) => formatMoney(n, bill.currency, lang);
  const close = () => setOpen(undefined);
  const role = billCapabilities({ hasKey: Boolean(key), inChat: boot.inChat });
  const activeWho = role.canMarkForOthers ? who : me;
  const current = bill.people.find((p) => activeWho && sameName(p, activeWho));
  const mine = split.people.find((p) => me && sameName(p.name, me));
  const showBack = role.isAuthor || phone.bills().length > 1;

  /** Joins when the name is new; from now on this phone marks for that person. */
  const iAm = (raw: string) => {
    const name = cleanName(raw);
    if (!bill.people.some((p) => sameName(p, name))) change({ type: "join", name });
    setMe(name);
    setWho(name);
    phone.setName(name);
    close();
  };

  const mark = (item: BillItem, units: number) => {
    if (!current) setOpen("who");
    else change({ type: "claim", item: item.id, name: current, units });
  };

  const share = <Share bill={bill} onQr={() => setOpen("qr")} />;

  return (
    <div class="page bill">
      <header class="bar">
        <button type="button" class="round" aria-label={t.toStart} onClick={() => go({ name: "home" })}>
          {showBack ? <Icon name="back" /> : <Logo />}
        </button>
        <h1>
          <bdi>{bill.title || t.dishes}</bdi>
        </h1>
        <button type="button" class="round" aria-label={t.menu} onClick={() => setOpen("menu")}>
          <Icon name="more" />
        </button>
      </header>

      {!online && (
        <p class="strip" role="status">
          {t.noLive}
        </p>
      )}

      <main class="columns">
        <div>
          {role.canShare && share}
          <section>
            {role.canMarkForOthers ? (
              <>
                <h2>{current ? t.markFor : t.whoAreYou}</h2>
                <div class="people" role="group" aria-label={t.markFor}>
                  {bill.people.map((name, i) => (
                    <button
                      type="button"
                      key={name}
                      aria-pressed={name === current}
                      onClick={() => {
                        setWho(name);
                        if (!me && !boot.inChat) setMe(name);
                      }}
                    >
                      <Avatar name={name} index={i} small />
                      <bdi>{name}</bdi>
                      {me && sameName(name, me) && <small>{t.you}</small>}
                    </button>
                  ))}
                  <button type="button" onClick={() => setOpen("friend")}>
                    <Icon name="plus" size={20} />
                    {t.addFriend}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>{current ? t.markingAs : t.whoAreYou}</h2>
                <div class="guest-bar">
                  {current ? (
                    <>
                      <span class="guest-me">
                        <Avatar name={current} index={bill.people.indexOf(current)} small />
                        <bdi>{current}</bdi>
                      </span>
                      <button type="button" class="link-btn" onClick={() => setOpen("who")}>
                        {t.switchPerson}
                      </button>
                    </>
                  ) : (
                    <button type="button" class="button primary" onClick={() => setOpen("who")}>
                      {t.whoAreYou}
                    </button>
                  )}
                </div>
              </>
            )}

            <div class="receipt">
              <p class="hint">{t.tapDishes}</p>
              <ul>
                {bill.items.map((item) => (
                  <Dish key={item.id} bill={bill} item={item} split={split} who={current} onMark={(n) => mark(item, n)} />
                ))}
              </ul>
            </div>
          </section>
        </div>

        <div>
          <Result bill={bill} split={split} me={me} author={role.canEditBill} onPerson={(person) => setOpen({ person })} change={change} />
        </div>
      </main>

      <footer class="dock">
        <div class="sum" aria-live="polite">
          <small>{t.yourShare}</small>
          <strong>{money(mine?.total ?? 0)}</strong>
          {bill.tipPercent > 0 && <small>{t.withTip(bill.tipPercent)}</small>}
        </div>
        {role.canShare ? (
          <LinkButton class="button" href={whatsappHref(summary(bill, t, lang))}>
            <WhatsAppIcon />
            {t.sendSummary}
          </LinkButton>
        ) : !me ? (
          <button type="button" class="button primary" onClick={() => setOpen("who")}>
            {t.whoAreYou}
          </button>
        ) : !online ? (
          <span class="dock-status warn" role="status">
            {t.notSaved}
          </span>
        ) : mine && mine.lines.length > 0 ? (
          <span class="dock-status good" role="status">
            <Icon name="check" size={18} />
            {t.marksSaved}
          </span>
        ) : (
          <span class="dock-status">{t.tapDishes}</span>
        )}
      </footer>

      {open === "who" && <WhoSheet bill={bill} onPick={iAm} onClose={close} />}
      {role.canMarkForOthers && open === "friend" && (
        <NameSheet
          title={t.addFriend}
          label={t.addFriendHint}
          button={t.add}
          bill={bill}
          onSave={(name) => {
            change({ type: "join", name });
            setWho(name);
            close();
          }}
          onClose={close}
        />
      )}
      {open === "rename" && me && (
        <NameSheet
          title={t.rename}
          label={t.yourName}
          button={t.save}
          value={me}
          bill={bill}
          onSave={(to) => {
            change({ type: "rename", name: me, to });
            setMe(to);
            setWho(to);
            phone.setName(to);
            close();
          }}
          onClose={close}
        />
      )}
      {role.canShare && open === "qr" && (
        <Sheet title={t.qrHint} onClose={close}>
          <img class="qr" src={api.qrUrl(id)} alt={billUrl(id)} width="280" height="280" />
        </Sheet>
      )}
      {typeof open === "object" && (
        <PersonSheet
          bill={bill}
          split={split}
          person={split.people.find((p) => p.name === open.person)}
          removable={role.canEditBill && !(me && sameName(open.person, me))}
          onRemove={() => {
            change({ type: "leave", name: open.person });
            if (who === open.person) setWho(me);
            close();
          }}
          onClose={close}
        />
      )}
      {open === "menu" && (
        <Sheet title={t.menu} onClose={close}>
          <div class="segments" role="group" aria-label={t.language}>
            {LANGUAGES.map((l) => (
              <button type="button" key={l} lang={l} aria-pressed={l === lang} onClick={() => setLang(l)}>
                {LANGUAGE_NAMES[l]}
              </button>
            ))}
          </div>
          {role.canEditBill && (
            <MenuItem icon="edit" onClick={() => (close(), setEditing(true))}>
              {t.editBill}
            </MenuItem>
          )}
          {mine && (
            <MenuItem icon="person" onClick={() => setOpen("rename")}>
              {t.rename}
            </MenuItem>
          )}
          {!role.canMarkForOthers && (
            <MenuItem icon="person" onClick={() => setOpen("who")}>
              {t.switchPerson}
            </MenuItem>
          )}
          {role.canShare && "share" in navigator && (
            <MenuItem
              icon="share"
              onClick={() => {
                close();
                // Rejects when the person closes the system window.
                navigator.share({ text: invitation(bill, t) }).catch(() => undefined);
              }}
            >
              {t.otherApp}
            </MenuItem>
          )}
          {!role.isAuthor && (
            <MenuItem
              icon="receipt"
              onClick={() => {
                close();
                go({ name: "home" });
              }}
            >
              {t.toStart}
            </MenuItem>
          )}
          {phone.bill(id) && (
            <MenuItem
              icon="receipt"
              onClick={() => {
                phone.forget(id);
                go({ name: "home" });
              }}
            >
              {t.forget}
            </MenuItem>
          )}
          {role.canEditBill && (
            <MenuItem icon="trash" danger onClick={() => setOpen("delete")}>
              {t.deleteBill}
            </MenuItem>
          )}
        </Sheet>
      )}
      {open === "delete" && (
        <Sheet title={t.deleteBill} onClose={close}>
          <p>{t.deleteAsk}</p>
          <button
            type="button"
            class="button danger"
            onClick={() =>
              api
                .remove(id, key)
                .then(() => {
                  phone.forget(id);
                  say(t.deleted);
                  go({ name: "home" });
                })
                .catch((e: unknown) => say(e instanceof ApiError && e.problem === "offline" ? t.offline : t.failed))
            }
          >
            {t.deleteBill}
          </button>
        </Sheet>
      )}
    </div>
  );
}

/** A link to another app: WhatsApp takes over the screen only when it is really there. */
function LinkButton(props: JSX.IntrinsicElements["a"]) {
  const web = String(props.href).startsWith("https:");
  return <a {...props} {...(web ? { target: "_blank", rel: "noopener" } : {})} />;
}

function Share({ bill, onQr }: { bill: Bill; onQr: () => void }) {
  const { t, say } = useApp();
  const [copied, setCopied] = useState(false);
  return (
    <section class="share">
      <LinkButton class="button whatsapp" href={whatsappHref(invitation(bill, t))}>
        <WhatsAppIcon />
        {t.whatsapp}
      </LinkButton>
      <div class="buttons">
        <button
          type="button"
          class="button"
          onClick={async () => {
            if (!(await copyText(billUrl(bill.id)))) return say(billUrl(bill.id));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          <Icon name={copied ? "check" : "link"} />
          <span aria-live="polite">{copied ? t.copied : t.copyLink}</span>
        </button>
        <button type="button" class="button square" aria-label={t.qr} title={t.qr} onClick={onQr}>
          <Icon name="qr" />
        </button>
      </div>
    </section>
  );
}

function Dish(props: {
  bill: Bill;
  item: BillItem;
  split: Split;
  who: string | undefined;
  onMark: (units: number) => void;
}) {
  const { t, lang } = useApp();
  const { bill, item, who } = props;
  const money = (n: number) => formatMoney(n, bill.currency, lang);
  const mine = who ? claimedUnits(item, who) : 0;
  const part = props.split.people
    .find((p) => p.name === who)
    ?.lines.find((l) => l.id === item.id)?.amount;
  const taken = item.qty - freeUnits(item);

  return (
    <li class={mine > 0 ? "dish mine" : "dish"}>
      <button type="button" class="row" aria-pressed={mine > 0} onClick={() => props.onMark(mine > 0 ? 0 : 1)}>
        <span class="tick">{mine > 0 && <Icon name="check" size={18} />}</span>
        <span class="grow">
          <span>
            <bdi>{item.name}</bdi>
            {item.qty > 1 && <small> × {item.qty}</small>}
          </span>
          {item.claims.length > 0 && (
            <span class="eaters">
              {item.claims.map((c) => (
                <Avatar key={c.name} name={c.name} index={bill.people.indexOf(c.name)} small />
              ))}
              {mine > 0 && part !== undefined && part !== item.price && <small>{t.share(money(part))}</small>}
              {item.qty > 1 && taken < item.qty && <small>{t.portions(taken, item.qty)}</small>}
              <span class="sr">{item.claims.map((c) => c.name).join(", ")}</span>
            </span>
          )}
        </span>
        <span class="price">{money(item.price)}</span>
      </button>
      {item.qty > 1 && mine > 0 && (
        <Stepper value={mine} min={0} max={LIMITS.qty} onChange={props.onMark} label={`${item.name}: ${t.quantity}`} />
      )}
    </li>
  );
}

function Result(props: {
  bill: Bill;
  split: Split;
  me: string | undefined;
  author: boolean;
  onPerson: (name: string) => void;
  change: (op: BillOp) => void;
}) {
  const { t, lang } = useApp();
  const { bill, split } = props;
  const money = (n: number) => formatMoney(n, bill.currency, lang);
  const seats = Math.max(bill.seats, bill.people.length);
  const away = seats - bill.people.length;
  const open = bill.items.some((i) => freeUnits(i) > 0);

  return (
    <section>
      <h2>{t.who}</h2>
      <ul class="card list">
        {split.people.map((p, i) => (
          <li key={p.name}>
            <button type="button" class="row" onClick={() => props.onPerson(p.name)}>
              <Avatar name={p.name} index={i} />
              <span class="grow">
                <strong>
                  <bdi>{p.name}</bdi>
                </strong>
                {props.me && sameName(p.name, props.me) && <small>{t.you}</small>}
              </span>
              <strong class="price">{money(p.total)}</strong>
              <Icon name="next" size={18} />
            </button>
          </li>
        ))}
        {split.open.map((sum, i) => (
          <li key={i} class="row quiet">
            <span class="avatar empty" aria-hidden="true" />
            <span class="grow">{t.guest(bill.people.length + i + 1)}</span>
            <strong class="price">{money(sum)}</strong>
          </li>
        ))}
        {split.left.total > 0 && (
          <li class="row quiet">
            <span class="avatar empty" aria-hidden="true" />
            <span class="grow">{t.notMarked}</span>
            <strong class="price">{money(split.left.total)}</strong>
          </li>
        )}
        {props.author && (open || bill.splitRest) && (
          <li>
            <label class="row switch">
              <span class="grow">
                {t.splitRest}
                <small>{t.splitRestHint(seats)}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={bill.splitRest}
                onChange={(e) => props.change({ type: "edit", edit: { splitRest: e.currentTarget.checked } })}
              />
            </label>
          </li>
        )}
        <li class="row total">
          <span class="grow">
            <strong>{t.total}</strong>
            {(split.tip > 0 || split.extra !== 0) && (
              <small>
                {[
                  ...(split.extra !== 0 ? [`${split.extra > 0 ? t.service : t.discount} ${money(split.extra)}`] : []),
                  ...(split.tip > 0 ? [`${t.tipLine(bill.tipPercent)} ${money(split.tip)}`] : []),
                ].join(" · ")}
              </small>
            )}
          </span>
          <strong class="price">{money(split.total)}</strong>
        </li>
      </ul>
      {away > 0 ? <p class="note">{t.waiting(away)}</p> : !open && <p class="note good">{t.allMarked}</p>}
    </section>
  );
}

function PersonSheet(props: {
  bill: Bill;
  split: Split;
  person: PersonShare | undefined;
  removable: boolean;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { t, lang } = useApp();
  const { bill, person } = props;
  if (!person) return null;
  const money = (n: number) => formatMoney(n, bill.currency, lang);
  return (
    <Sheet title={person.name} onClose={props.onClose}>
      <ul class="lines">
        {person.lines.length === 0 && <li>{t.nobody}</li>}
        {person.lines.map((line) => (
          <li key={line.id}>
            <span class="grow">
              <bdi>{bill.items.find((i) => i.id === line.id)?.name}</bdi>
            </span>
            <span class="price">{money(line.amount)}</span>
          </li>
        ))}
        {person.extra !== 0 && (
          <li>
            <span class="grow">{person.extra > 0 ? t.service : t.discount}</span>
            <span class="price">{money(person.extra)}</span>
          </li>
        )}
        {person.tip > 0 && (
          <li>
            <span class="grow">{t.tipLine(bill.tipPercent)}</span>
            <span class="price">{money(person.tip)}</span>
          </li>
        )}
        <li class="total">
          <strong class="grow">{t.total}</strong>
          <strong class="price">{money(person.total)}</strong>
        </li>
      </ul>
      {props.removable && (
        <button type="button" class="button plain danger" onClick={props.onRemove}>
          {t.removePerson}
        </button>
      )}
    </Sheet>
  );
}

function WhoSheet(props: { bill: Bill; onPick: (name: string) => void; onClose: () => void }) {
  const { t } = useApp();
  return (
    <Sheet title={t.whoAreYou} onClose={props.onClose}>
      <p class="note">{t.whoHint}</p>
      {props.bill.people.length > 0 && (
        <div class="people wrap">
          {props.bill.people.map((name, i) => (
            <button type="button" key={name} onClick={() => props.onPick(name)}>
              <Avatar name={name} index={i} small />
              <bdi>{name}</bdi>
            </button>
          ))}
        </div>
      )}
      <NameForm
        label={props.bill.people.length > 0 ? t.iAmNew : t.yourName}
        button={t.go}
        value={phone.name()}
        bill={props.bill}
        onSave={props.onPick}
      />
    </Sheet>
  );
}

function NameSheet(props: Parameters<typeof NameForm>[0] & { title: string; onClose: () => void }) {
  return (
    <Sheet title={props.title} onClose={props.onClose}>
      <NameForm {...props} />
    </Sheet>
  );
}

function NameForm(props: {
  label: string;
  button: string;
  value?: string;
  bill: Bill;
  onSave: (name: string) => void;
}) {
  const { t } = useApp();
  const [name, setName] = useState(props.value ?? "");
  const [error, setError] = useState<string>();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const clean = cleanName(name);
        if (!clean) return setError(t.needName);
        const taken = props.bill.people.some((p) => sameName(p, clean));
        if (taken && !(props.value && sameName(props.value, clean) && props.button === t.save)) {
          return setError(t.taken);
        }
        props.onSave(clean);
      }}
    >
      <label class="field">
        <span>{props.label}</span>
        <input
          value={name}
          maxLength={LIMITS.personName}
          autocomplete="given-name"
          enterkeyhint="done"
          dir="auto"
          aria-invalid={Boolean(error)}
          onInput={(e) => {
            setName(e.currentTarget.value);
            setError(undefined);
          }}
        />
        {error && (
          <small class="error" role="alert">
            {error}
          </small>
        )}
      </label>
      <button type="submit" class="button primary">
        {props.button}
      </button>
    </form>
  );
}

export function Missing({ deleted }: { deleted?: boolean }) {
  const { t, go } = useApp();
  return (
    <div class="page scan">
      <span class="sign">
        <Icon name="receipt" size={36} />
      </span>
      <h1>{deleted ? t.deleted : t.missing}</h1>
      {!deleted && <p class="note">{t.missingHint}</p>}
      <button type="button" class="button primary" onClick={() => go({ name: "home" }, true)}>
        {t.toStart}
      </button>
    </div>
  );
}
