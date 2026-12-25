import { render } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { BillScreen, Missing } from "./BillView.js";
import { boot } from "./boot.js";
import { connectChat } from "./chat.js";
import { Home } from "./Home.js";
import { phone } from "./phone.js";
import { Review } from "./Review.js";
import { TEXTS } from "./texts.js";
import { App, type AppContext, type Screen } from "./ui.js";

function fromAddress(): Screen {
  if (boot.inChat) return boot.bill ? { name: "bill", id: boot.bill.id } : { name: "home" };
  const id = /^\/b\/([^/]+)/.exec(location.pathname)?.[1] ?? new URLSearchParams(location.search).get("bill_id");
  if (id) return boot.missing && !phone.bill(id) ? { name: "missing" } : { name: "bill", id: decodeURIComponent(id) };
  return location.pathname === "/new" ? { name: "review" } : { name: "home" };
}

const toAddress = (screen: Screen): string =>
  screen.name === "bill" ? `/b/${screen.id}` : screen.name === "review" ? "/new" : "/";

function Root() {
  const [screen, setScreen] = useState(fromAddress);
  const [lang, setLang] = useState(phone.language);
  const [toast, setToast] = useState<{ text: string }>();
  const timer = useRef<number>(undefined);

  const context = useMemo<AppContext>(
    () => ({
      t: TEXTS[lang],
      lang,
      setLang(next) {
        phone.setLanguage(next);
        setLang(next);
      },
      say(text) {
        clearTimeout(timer.current);
        setToast({ text });
        timer.current = window.setTimeout(() => setToast(undefined), 4000);
      },
      go(next, replace) {
        if (!boot.inChat) {
          history[replace ? "replaceState" : "pushState"](null, "", toAddress(next));
          document.title = "Splittel";
        }
        window.scrollTo(0, 0);
        setScreen(next);
      },
    }),
    [lang]
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "he" ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => {
    if (boot.inChat) {
      connectChat((bill, key) => {
        phone.remember({ bill, key, openedAt: Date.now() });
        setScreen({ name: "bill", id: bill.id });
      });
      return;
    }
    const back = () => setScreen(fromAddress());
    window.addEventListener("popstate", back);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => window.removeEventListener("popstate", back);
  }, []);

  return (
    <App.Provider value={context}>
      {screen.name === "home" && <Home />}
      {screen.name === "review" && <Review />}
      {screen.name === "missing" && <Missing />}
      {screen.name === "bill" && <BillScreen key={screen.id} id={screen.id} />}
      <div class="toast" role="status">
        {toast && <span>{toast.text}</span>}
      </div>
    </App.Provider>
  );
}

render(<Root />, document.getElementById("app")!);
