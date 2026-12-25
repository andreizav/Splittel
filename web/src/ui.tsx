import { createContext, type ComponentChildren, type CSSProperties, type TargetedEvent } from "preact";
import { useContext, useEffect, useRef } from "preact/hooks";
import type { Language } from "../../src/web/language.js";
import type { Texts } from "./texts.js";

export interface AppContext {
  t: Texts;
  lang: Language;
  setLang: (lang: Language) => void;
  say: (text: string) => void;
  go: (screen: Screen, replace?: boolean) => void;
}

export type Screen =
  | { name: "home" }
  | { name: "review" }
  | { name: "bill"; id: string }
  | { name: "missing" };

export const App = createContext<AppContext>(null!);
export const useApp = (): AppContext => useContext(App);

const PATHS = {
  camera: "M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM12 17.2a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4Z",
  image: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM3.5 17l5-5 4 4 3-3 5 5M15.5 9.5h.01",
  more: "M12 5.5h.01M12 12h.01M12 18.5h.01",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  check: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  edit: "M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4",
  trash: "M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5.5M13.5 11v5.5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.700l1-1",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM20 14v2.500M14 20h2.500M20 20h-.01",
  share: "M12 15V4M8 7.500 12 3.500l4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3.500 12h17M12 3c5 5.500 5 12.500 0 18M12 3c-5 5.500-5 12.500 0 18",
  keyboard: "M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM7 10h.01M10.500 10h.01M14 10h.01M17 10h.01M8 14h8",
  shield: "M12 3l7.500 3v5.500c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V6L12 3Z",
  person: "M12 11.500a3.700 3.700 0 1 0 0-7.500 3.700 3.700 0 0 0 0 7.500ZM5 20c.6-3.600 3.300-5.500 7-5.500s6.400 1.900 7 5.500",
  coins: "M9 11.500c3.300 0 6-1.300 6-3s-2.700-3-6-3-6 1.300-6 3 2.700 3 6 3ZM3 8.500v4c0 1.700 2.700 3 6 3M15 11.500c3.300 0 6 1.300 6 3s-2.700 3-6 3-6-1.300-6-3 2.700-3 6-3ZM9 14.500v2.500c0 1.700 2.700 3 6 3s6-1.300 6-3v-2.500",
  warn: "M12 4 2.500 20h19L12 4ZM12 10v5M12 17.500h.01",
  receipt: "M6 3.500h12v17l-2-1.500-2 1.500-2-1.500-2 1.500-2-1.500-2 1.500v-17ZM9 8.500h6M9 12.500h6",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  const flip = name === "back" || name === "next";
  return (
    <svg class={flip ? "icon flip" : "icon"} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function WhatsAppIcon() {
  return (
    <svg class="icon solid" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.200a9.700 9.700 0 0 0-8.300 14.700L2.200 21.800l5-1.400A9.700 9.700 0 1 0 12 2.200Zm0 17.700c-1.500 0-3-.4-4.200-1.200l-.3-.2-3 .8.8-2.900-.2-.3A8 8 0 1 1 12 19.900Zm4.400-6c-.2-.1-1.400-.7-1.600-.8-.2-.1-.4-.1-.5.1l-.8 1c-.1.1-.3.2-.5.1a6.500 6.500 0 0 1-3.300-2.900c-.2-.4.200-.4.700-1.200v-.4l-.7-1.800c-.2-.5-.4-.4-.5-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 1.900s.8 2.200.9 2.400c.1.100 1.600 2.500 4 3.500 1.500.6 2 .7 2.800.6.400-.1 1.400-.6 1.600-1.100.2-.6.2-1 .1-1.100 0-.1-.2-.2-.4-.300Z" />
    </svg>
  );
}

/** Bottom sheet on a phone, a window in the middle on a big screen. "Back" and Esc close it. */
export function Sheet(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  const { t } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const replaced = useRef(false);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // Otherwise the browser puts the focus on the cross, or opens the keyboard over the choices.
    if (!dialog.querySelector("[autofocus]")) dialog.focus();
    return () => {
      // One sheet may replace another: closing this one must not close the next.
      replaced.current = true;
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      class="sheet"
      tabIndex={-1}
      aria-label={props.title}
      onClose={() => replaced.current || props.onClose()}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div class="sheet-body">
        <header>
          <h2>{props.title}</h2>
          <button type="button" class="round" aria-label={t.close} onClick={() => ref.current?.close()}>
            <svg class="icon" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>
        {props.children}
      </div>
    </dialog>
  );
}

export function MenuItem(props: {
  icon: IconName;
  children: ComponentChildren;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
}) {
  const inside = (
    <>
      <Icon name={props.icon} />
      <span>{props.children}</span>
    </>
  );
  const cls = props.danger ? "menu-item danger" : "menu-item";
  return props.href ? (
    <a class={cls} href={props.href}>
      {inside}
    </a>
  ) : (
    <button type="button" class={cls} onClick={props.onClick}>
      {inside}
    </button>
  );
}

export function Stepper(props: {
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  label: string;
}) {
  const { t } = useApp();
  const { value, min, max, onChange } = props;
  return (
    <div class="stepper" role="group" aria-label={props.label}>
      <button type="button" aria-label={t.less} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Icon name="minus" size={20} />
      </button>
      <output>{value}</output>
      <button type="button" aria-label={t.more} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Icon name="plus" size={20} />
      </button>
    </div>
  );
}

const HUES = [158, 24, 262, 205, 340, 48, 100, 300, 185, 5];

/** The colour follows the place in the bill, so everybody sees the same colours. */
export function Avatar({ name, index, small }: { name: string; index: number; small?: boolean }) {
  return (
    <span
      class={small ? "avatar small" : "avatar"}
      style={{ "--h": HUES[index % HUES.length] } as CSSProperties}
      aria-hidden="true"
    >
      {[...name.trim()][0]?.toLocaleUpperCase() ?? "?"}
    </span>
  );
}

export function PhotoButtons({ onPhoto }: { onPhoto: (photo: File) => void }) {
  const { t } = useApp();
  const pick = (e: TargetedEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (file) onPhoto(file);
  };
  return (
    <>
      <label class="button primary huge">
        <Icon name="camera" size={28} />
        {t.takePhoto}
        <input type="file" accept="image/*" capture="environment" onChange={pick} />
      </label>
      <label class="button plain">
        <Icon name="image" />
        {t.gallery}
        <input type="file" accept="image/*" onChange={pick} />
      </label>
    </>
  );
}
