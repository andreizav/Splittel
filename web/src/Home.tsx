import { useEffect, useRef, useState } from "preact/hooks";
import { computeSplit } from "../../src/core/bill.js";
import { LANGUAGES } from "../../src/web/language.js";
import { api, ApiError, type Problem } from "./api.js";
import { pageUrl } from "./boot.js";
import { formatMoney } from "./money.js";
import { phone } from "./phone.js";
import { shrinkPhoto } from "./photo.js";
import { emptyDraft, type Draft } from "./Review.js";
import { Icon, MenuItem, PhotoButtons, Sheet, useApp } from "./ui.js";

const LANGUAGE_NAMES = { en: "English", he: "עברית", ru: "Русский" } as const;

export function Home() {
  const { t, lang, go } = useApp();
  const [photo, setPhoto] = useState<File>();
  const [menu, setMenu] = useState(false);
  const [, refresh] = useState(0);
  const bills = phone.bills();
  const draft = phone.draft();

  const start = (next: Draft) => {
    phone.setDraft(next);
    go({ name: "review" });
  };

  if (photo) {
    return (
      <Scan
        photo={photo}
        onPhoto={setPhoto}
        onCancel={() => setPhoto(undefined)}
        onManual={() => start(emptyDraft())}
        onReady={start}
      />
    );
  }

  return (
    <div class="page home">
      <header class="bar">
        <span class="logo">
          <Logo /> Splittel
        </span>
        <button type="button" class="round" aria-label={t.menu} onClick={() => setMenu(true)}>
          <Icon name="more" />
        </button>
      </header>

      <main>
        {bills.length === 0 && <Picture />}
        <h1>{t.tagline}</h1>
        {bills.length === 0 && (
          <ol class="steps">
            <li>{t.step1}</li>
            <li>{t.step2}</li>
            <li>{t.step3}</li>
          </ol>
        )}
        <div class="actions">
          <PhotoButtons onPhoto={setPhoto} />
        </div>

        {draft && draft.items.length > 0 && (
          <section>
            <h2>{t.draft}</h2>
            <button type="button" class="card row" onClick={() => go({ name: "review" })}>
              <Icon name="receipt" />
              <span class="grow">
                <strong>{draft.title || t.dishes}</strong>
                <small>{t.draftOpen}</small>
              </span>
              <Icon name="next" size={20} />
            </button>
          </section>
        )}

        {bills.length > 0 && (
          <section>
            <h2>{t.recent}</h2>
            <ul class="card list">
              {bills.map(({ bill, me }) => {
                const split = computeSplit(bill);
                const mine = split.people.find((p) => p.name === me);
                return (
                  <li key={bill.id}>
                    <button type="button" class="row" onClick={() => go({ name: "bill", id: bill.id })}>
                      <span class="grow">
                        <strong>
                          <bdi>{bill.title || t.dishes}</bdi>
                        </strong>
                        <small>{day(bill.createdAt, lang)}</small>
                      </span>
                      <span class="end">
                        <strong>{formatMoney(split.total, bill.currency, lang)}</strong>
                        {mine && mine.total > 0 && (
                          <small>{t.yours(formatMoney(mine.total, bill.currency, lang))}</small>
                        )}
                      </span>
                      <Icon name="next" size={20} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>

      <footer class="home-foot">
        {t.photoNote} <a href={pageUrl(`/privacy?lang=${lang}`)}>{t.privacy}</a>
      </footer>

      {menu && (
        <HomeMenu
          onClose={() => setMenu(false)}
          onManual={() => start(emptyDraft())}
          onCleared={() => refresh((n) => n + 1)}
        />
      )}
    </div>
  );
}

function day(iso: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, { day: "numeric", month: "long" }).format(new Date(iso));
}

export function Logo() {
  return (
    <svg width="30" height="30" viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="11" fill="#0b7a55" />
      <path d="M11 10h12v24l-2 2.500-2-2.500-2 2.500-2-2.500-2 2.500-2-2.500Z" fill="#fff" />
      <path d="M25 13h12v24l-2 2.500-2-2.500-2 2.500-2-2.500-2 2.500-2-2.500Z" fill="#8ff0c4" />
      <path d="M14 17h4M14 22h6M14 27h6" stroke="#0b7a55" stroke-width="2" stroke-linecap="round" />
      <path d="M28 20h4M28 25h6M28 30h6" stroke="#0b5c41" stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

/** What the app does, without words: every line of the receipt finds its person. */
function Picture() {
  return (
    <div class="picture" aria-hidden="true">
      {[[0], [1, 2], [2], [0, 1, 2]].map((who, row) => (
        <p key={row}>
          <i />
          {who.map((n) => (
            <b key={n} class={`p${n}`} />
          ))}
        </p>
      ))}
    </div>
  );
}

function HomeMenu(props: { onClose: () => void; onManual: () => void; onCleared: () => void }) {
  const { t, lang, setLang } = useApp();
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <Sheet title={t.clearPhone} onClose={props.onClose}>
        <p>{t.clearPhoneAsk}</p>
        <button
          type="button"
          class="button danger"
          onClick={() => {
            phone.clear();
            props.onCleared();
            props.onClose();
          }}
        >
          {t.clear}
        </button>
      </Sheet>
    );
  }
  return (
    <Sheet title={t.menu} onClose={props.onClose}>
      <div class="segments" role="group" aria-label={t.language}>
        {LANGUAGES.map((l) => (
          <button type="button" key={l} lang={l} aria-pressed={l === lang} onClick={() => setLang(l)}>
            {LANGUAGE_NAMES[l]}
          </button>
        ))}
      </div>
      <MenuItem icon="keyboard" onClick={props.onManual}>
        {t.manual}
      </MenuItem>
      <MenuItem icon="shield" href={pageUrl(`/privacy?lang=${lang}`)}>
        {t.privacy}
      </MenuItem>
      <MenuItem icon="trash" onClick={() => setAsking(true)}>
        {t.clearPhone}
      </MenuItem>
    </Sheet>
  );
}

function Scan(props: {
  photo: File;
  onPhoto: (photo: File) => void;
  onCancel: () => void;
  onManual: () => void;
  onReady: (draft: Draft) => void;
}) {
  const { t } = useApp();
  const [problem, setProblem] = useState<Problem>();
  const [attempt, setAttempt] = useState(0);
  const ready = useRef(props.onReady);
  ready.current = props.onReady;

  useEffect(() => {
    const stop = new AbortController();
    setProblem(undefined);
    shrinkPhoto(props.photo)
      .then((small) => api.scan(small, phone.currency(), stop.signal))
      .then((found) => {
        if (stop.signal.aborted) return;
        ready.current({
          ...emptyDraft(),
          title: found.title,
          currency: found.currency,
          items: found.items,
          extra: found.extra,
          paper: found.total,
          rough: found.rough,
          meta: found.meta,
          // A receipt with a service charge already has its tip.
          tipPercent: found.extra > 0 ? 0 : emptyDraft().tipPercent,
        });
      })
      .catch((error: unknown) => {
        if (stop.signal.aborted) return;
        setProblem(error instanceof ApiError ? error.problem : "server");
      });
    return () => stop.abort();
  }, [props.photo, attempt]);

  if (!problem) {
    return (
      <div class="page scan" role="status">
        <div class="paper-scan" aria-hidden="true">
          <i /> <i /> <i /> <i /> <i />
        </div>
        <h1>{t.reading}</h1>
        <p class="note">{t.readingHint}</p>
        <button type="button" class="button plain" onClick={props.onCancel}>
          {t.cancel}
        </button>
      </div>
    );
  }

  const [title, hint] =
    problem === "offline"
      ? [t.offline, t.offlineHint]
      : problem === "too_many_requests"
        ? [t.tooMany, t.tooManyHint]
        : problem === "server"
          ? [t.failed, t.failedHint]
          : [t.unreadable, t.unreadableHint];
  const samePhotoMayWork = problem === "offline" || problem === "too_many_requests" || problem === "server";

  return (
    <div class="page scan">
      <header class="bar">
        <button type="button" class="round" aria-label={t.back} onClick={props.onCancel}>
          <Icon name="back" />
        </button>
      </header>
      <span class="sign">
        <Icon name="warn" size={36} />
      </span>
      <div role="alert">
        <h1>{title}</h1>
        <p class="note">{hint}</p>
      </div>
      <div class="actions">
        {samePhotoMayWork ? (
          <button type="button" class="button primary" onClick={() => setAttempt((n) => n + 1)}>
            {t.retry}
          </button>
        ) : (
          <PhotoButtons onPhoto={props.onPhoto} />
        )}
        <button type="button" class="button plain" onClick={props.onManual}>
          <Icon name="keyboard" />
          {t.manual}
        </button>
      </div>
    </div>
  );
}
