import type { Language } from "./language.js";

/**
 * Privacy policy and terms in three languages. Whatever changes in the way data is handled must
 * change here and in the "Data safety" form of Google Play in the same release.
 */

const DATE: Record<Language, string> = {
  en: "25 December 2026",
  he: "25 בדצמבר 2026",
  ru: "25 декабря 2026 г.",
};
const ISSUES = "https://github.com/andreizav/Splittel/issues";
const link = (url: string, text: string) => `<a href="${url}">${text}</a>`;
const GEMINI = "https://ai.google.dev/gemini-api/terms";
const RAILWAY = "https://railway.com/legal/privacy";

type Section = [heading: string, ...paragraphs: string[]];
interface Doc {
  title: string;
  lead: string;
  sections: Section[];
}

const PRIVACY: Record<Language, Doc> = {
  en: {
    title: "Privacy Policy",
    lead: "Applies to the Android app Splittel (com.andreizav.splittel), to this website and to the Splittel tools in AI chats. No account is required, this version has no ads (future versions may show ads), and we do not sell personal data.",
    sections: [
      [
        "Photo of the receipt",
        `Only when you take or choose a photo, it goes over an encrypted connection to our server and is read by an AI model (currently the Google Gemini API; ${link(GEMINI, "Google's terms")}). Google does not use it to improve its products, but keeps requests for up to 55 days to detect abuse. If the AI model is not available, our server reads the photo itself. Our server does not store the photo file.`,
        "Before you take the photo, cover a card number, a name or a phone if they are printed on the receipt.",
      ],
      [
        "Public receipt and menu prices",
        "Non-personal public details from receipts — restaurant name, city or branch address (if printed), receipt date and time, dish names, quantities, prices, currency, totals, tip and number of people — are stored in our database to build restaurant price comparisons and statistics. Phone numbers, card numbers, emails and names that we recognize are removed before storage. Until a shared bill is deleted, its record carries a one-way code instead of a link, so that corrections reach it; the code is erased together with the bill. These anonymized public records are kept independently of the 90-day deletion of private shared bills.",
      ],
      [
        "The shared bill",
        "The name of the place, dishes, prices, the names or nicknames that you and your friends type, and who marked what are stored on our server so that everyone at the table sees the same bill.",
        "<strong>Anyone who has the link can open the bill and mark dishes.</strong> Send it only to those who share the bill.",
        "A bill is deleted automatically 90 days after its last change. The author can delete it at any time: open the bill, then ⋯ → Delete the bill.",
      ],
      [
        "On your phone",
        "Your name, the language, the list of your recent bills and the keys that let you change them are kept only on your device. To erase them, press ⋯ → Clear this phone on the start screen or clear the data of the app.",
      ],
      [
        "Technical data",
        `The server uses your IP address in memory to stop floods of requests. Our hosting provider, ${link(RAILWAY, "Railway")}, may keep ordinary access logs for a short time.`,
      ],
      [
        "Advertising",
        "The current version displays no ads and includes no advertising SDKs. Future versions may introduce advertising; before ads are enabled, this policy and the store declarations will be updated.",
      ],
      [
        "In AI chats",
        "When you ask an assistant such as Gemini to split a bill with Splittel, we receive the dishes, prices and names it sends us and make the same kind of shared bill. Public dish and restaurant prices without personal names are saved in the price database. If you link an account there, we store a random identifier and the bills made with it.",
      ],
      [
        "Who receives data",
        "Only the services that make Splittel work: Railway (hosting) and the AI provider (currently Google, for reading the photo). When you press the WhatsApp button, WhatsApp opens with the link in the text; what happens next is covered by its own policy.",
      ],
      ["Children", "Splittel is meant for adults and is not directed at children."],
      [
        "Questions and deletion requests",
        `Write to the developer's email on the Google Play page of the app or open ${link(ISSUES, "an issue")} (do not put a link to your bill there, issues are public).`,
      ],
    ],
  },
  he: {
    title: "מדיניות פרטיות",
    lead: "חלה על אפליקציית Splittel לאנדרואיד (com.andreizav.splittel), על האתר הזה ועל הכלים של Splittel בצ'אטים של בינה מלאכותית. אין צורך בחשבון, גרסה זו ללא פרסומות (בגרסאות עתידיות עשויות להופיע פרסומות), ואיננו מוכרים מידע אישי.",
    sections: [
      [
        "תמונת הקבלה",
        `רק כשאתם מצלמים או בוחרים תמונה, היא נשלחת בחיבור מוצפן לשרת שלנו ומפוענחת על ידי מודל AI (כיום Google Gemini API; ${link(GEMINI, "התנאים של Google")}). Google לא משתמשת בה לשיפור המוצרים שלה, אבל שומרת בקשות עד 55 יום כדי לזהות שימוש לרעה. אם מודל ה-AI לא זמין, השרת שלנו קורא את התמונה בעצמו. השרת שלנו אינו שומר את קובץ התמונה.`,
        "לפני הצילום כסו מספר כרטיס, שם או טלפון אם הם מודפסים על הקבלה.",
      ],
      [
        "נתוני קבלות ומחירי מנות ציבוריים",
        "פרטים ציבוריים שאינם אישיים מהקבלה — שם המקום, עיר או כתובת הסניף (אם הודפסו), תאריך ושעה, שמות המנות, כמויות, מחירים, מטבע, סכומים, טיפ ומספר הסועדים — נשמרים במסד הנתונים שלנו לצורך השוואת מחירים וסטטיסטיקה של מסעדות. טלפונים, מספרי כרטיס, אימיילים ושמות שאנו מזהים מוסרים לפני השמירה. עד שהחשבון המשותף נמחק, הרשומה נושאת קוד חד-כיווני במקום קישור, כדי שתיקונים יגיעו אליה; הקוד נמחק יחד עם החשבון. רשומות ציבוריות אלו נשמרות ללא תלות במחיקת החשבונות הפרטיים אחרי 90 יום.",
      ],
      [
        "החשבון המשותף",
        "שם המקום, המנות, המחירים, השמות או הכינויים שאתם והחברים מקלידים ומי סימן מה נשמרים בשרת שלנו, כדי שכולם סביב השולחן יראו את אותו חשבון.",
        "<strong>כל מי שיש לו את הקישור יכול לפתוח את החשבון ולסמן מנות.</strong> שלחו אותו רק למי שמתחלק איתכם.",
        "חשבון נמחק אוטומטית 90 יום אחרי השינוי האחרון. מי שיצר אותו יכול למחוק אותו בכל רגע: בחשבון, ⋯ ← מחיקת החשבון.",
      ],
      [
        "בטלפון שלכם",
        "השם שלכם, השפה, רשימת החשבונות האחרונים והמפתחות שמאפשרים לשנות אותם נשמרים רק במכשיר. כדי למחוק אותם: ⋯ ← ניקוי הטלפון הזה במסך הראשון, או מחיקת נתוני האפליקציה.",
      ],
      [
        "מידע טכני",
        `השרת משתמש בכתובת ה-IP שלכם בזיכרון בלבד כדי לעצור הצפה של בקשות. ספק האחסון שלנו, ${link(RAILWAY, "Railway")}, עשוי לשמור יומני גישה רגילים לזמן קצר.`,
      ],
      [
        "פרסומות",
        "הגרסה הנוכחית אינה מציגה פרסומות ואינה כוללת רכיבי SDK של פרסום. בגרסאות עתידיות עשויות להתווסף פרסומות; לפני הפעלתן נעדכן מדיניות זו ואת הצהרות החנות.",
      ],
      [
        "בצ'אטים של בינה מלאכותית",
        "כשאתם מבקשים מעוזר כמו Gemini לחלק חשבון עם Splittel, אנו מקבלים את המנות, המחירים והשמות שהוא שולח ויוצרים אותו סוג של חשבון משותף. מחירי מנות ומסעדות ציבוריים ללא שמות אישיים נשמרים במסד המחירים. אם מקשרים שם חשבון, אנו שומרים מזהה אקראי ואת החשבונות שנוצרו איתו.",
      ],
      [
        "מי מקבל מידע",
        "רק השירותים שמפעילים את Splittel: ‏Railway (אחסון) וספק מודל ה-AI (כיום Google, לקריאת התמונה). בלחיצה על כפתור WhatsApp נפתח WhatsApp עם הקישור בתוך ההודעה; מה שקורה אחר כך כפוף למדיניות שלו.",
      ],
      ["ילדים", "Splittel מיועדת למבוגרים ואינה פונה לילדים."],
      [
        "שאלות ובקשות מחיקה",
        `כתבו לאימייל של המפתח בדף האפליקציה ב-Google Play או פתחו ${link(ISSUES, "פנייה")} (אל תכתבו שם קישור לחשבון שלכם, הפניות גלויות לכולם).`,
      ],
    ],
  },
  ru: {
    title: "Политика конфиденциальности",
    lead: "Относится к приложению Splittel для Android (com.andreizav.splittel), к этому сайту и к инструментам Splittel в чатах с ИИ. Аккаунт не нужен, на первых этапах реклама не показывается (в будущих версиях реклама может появиться), личные данные мы не продаём.",
    sections: [
      [
        "Фото чека",
        `Только когда вы снимаете или выбираете фото, оно по защищённому соединению уходит на наш сервер и читается AI-моделью (сейчас это Google Gemini API; ${link(GEMINI, "условия Google")}). Google не использует фото для улучшения своих продуктов, но хранит запросы до 55 дней, чтобы находить злоупотребления. Если модель недоступна, фото читает сам сервер. Наш сервер не сохраняет файл фотографии.`,
        "Перед съёмкой закройте номер карты, имя или телефон, если они напечатаны на чеке.",
      ],
      [
        "Публичные данные чеков и цен",
        "Неперсональные публичные сведения из чека — название заведения, город или адрес филиала (если напечатаны), дата и время чека, названия блюд, количество, цены, валюта, итоги, чаевые и число людей — сохраняются в нашей базе данных для выборки и статистики цен в ресторанах. Телефоны, номера карт, email, фискальные номера и имена, которые мы распознали, удаляются до записи. Пока общий счёт не удалён, запись хранит вместо ссылки необратимый код, чтобы в неё попадали исправления; код стирается вместе со счётом. Эти обезличенные записи хранятся независимо от удаления приватных счетов через 90 дней.",
      ],
      [
        "Общий счёт",
        "Название места, блюда, цены, имена или прозвища, которые вводите вы и друзья, и кто что отметил, хранятся на нашем сервере, чтобы все за столом видели один и тот же счёт.",
        "<strong>Открыть счёт и отметить блюда может любой, у кого есть ссылка.</strong> Отправляйте её только тем, с кем делите счёт.",
        "Счёт удаляется сам через 90 дней после последнего изменения. Автор может удалить его в любой момент: в счёте ⋯ → Удалить счёт.",
      ],
      [
        "На вашем телефоне",
        "Ваше имя, язык, список последних счетов и ключи, которые позволяют их менять, хранятся только на устройстве. Чтобы стереть их, нажмите ⋯ → Очистить этот телефон на первом экране или очистите данные приложения.",
      ],
      [
        "Технические данные",
        `Сервер использует ваш IP-адрес только в памяти, чтобы остановить поток лишних запросов. Наш хостинг ${link(RAILWAY, "Railway")} может недолго хранить обычные журналы обращений.`,
      ],
      [
        "Реклама",
        "В текущей версии нет рекламы и рекламных SDK. В будущих версиях может появиться реклама; до её включения эта политика и анкеты в магазине приложений будут обновлены.",
      ],
      [
        "В чатах с ИИ",
        "Когда вы просите помощника, например Gemini, разделить счёт через Splittel, мы получаем блюда, цены и имена, которые он передаёт, и создаём такой же общий счёт. Публичные цены блюд и заведений без личных имён сохраняются в базу цен. Если вы привяжете там аккаунт, мы храним случайный идентификатор и счета, созданные с ним.",
      ],
      [
        "Кто получает данные",
        "Только сервисы, на которых работает Splittel: Railway (хостинг) и провайдер AI-модели (сейчас Google, для чтения фото). По кнопке WhatsApp открывается WhatsApp со ссылкой в тексте; дальше действует его собственная политика.",
      ],
      ["Дети", "Splittel рассчитан на взрослых и не предназначен для детей."],
      [
        "Вопросы и запросы на удаление",
        `Напишите на почту разработчика на странице приложения в Google Play или создайте ${link(ISSUES, "обращение")} (не указывайте там ссылку на свой счёт: обращения видны всем).`,
      ],
    ],
  },
};

const TERMS: Record<Language, Doc> = {
  en: {
    title: "Terms of Use",
    lead: "Splittel is a free calculator for a shared bill.",
    sections: [
      ["What it does", "It reads a receipt from a photo, splits the amounts and shows everyone their share. It does not move money, does not hold it and is not a payment or financial service."],
      ["Check the numbers", "Reading a photo can go wrong. Compare the lines and the total with the paper receipt before you pay or ask friends to pay."],
      ["Links", "Anyone with the link to a bill can open it and mark dishes. Send it only to people you share the bill with, and do not type other people's private details into it."],
      ["No warranty", "The service is provided as is, may change or stop, and is used at your own risk as far as the law allows."],
    ],
  },
  he: {
    title: "תנאי שימוש",
    lead: "Splittel הוא מחשבון חינמי לחשבון משותף.",
    sections: [
      ["מה הוא עושה", "קורא קבלה מתמונה, מחלק את הסכומים ומראה לכל אחד את החלק שלו. הוא לא מעביר כסף, לא מחזיק כסף ואינו שירות תשלום או שירות פיננסי."],
      ["בדקו את המספרים", "קריאת תמונה עלולה לטעות. השוו את השורות והסכום לקבלה המודפסת לפני שאתם משלמים או מבקשים מחברים לשלם."],
      ["קישורים", "כל מי שיש לו קישור לחשבון יכול לפתוח אותו ולסמן מנות. שלחו אותו רק למי שמתחלק איתכם, ואל תכתבו בו פרטים אישיים של אחרים."],
      ["ללא אחריות", "השירות ניתן כמות שהוא, עשוי להשתנות או להיפסק, והשימוש בו באחריותכם ככל שהחוק מתיר."],
    ],
  },
  ru: {
    title: "Условия использования",
    lead: "Splittel — бесплатный калькулятор общего счёта.",
    sections: [
      ["Что он делает", "Читает чек с фото, делит суммы и показывает каждому его долю. Он не переводит и не хранит деньги и не является платёжным или финансовым сервисом."],
      ["Проверяйте цифры", "При чтении фото возможны ошибки. Сверьте строки и итог с бумажным чеком, прежде чем платить или просить друзей заплатить."],
      ["Ссылки", "Любой, у кого есть ссылка на счёт, может открыть его и отметить блюда. Отправляйте её только тем, с кем делите счёт, и не вписывайте туда чужие личные данные."],
      ["Без гарантий", "Сервис предоставляется как есть, может измениться или прекратить работу; вы пользуетесь им на свой риск в пределах, допустимых законом."],
    ],
  },
};

const NAMES: Record<Language, string> = { en: "English", he: "עברית", ru: "Русский" };

export function legalPage(kind: "privacy" | "terms", lang: Language): string {
  const doc = (kind === "privacy" ? PRIVACY : TERMS)[lang];
  const languages = (Object.keys(NAMES) as Language[])
    .map((l) => (l === lang ? `<span>${NAMES[l]}</span>` : link(`/${kind}?lang=${l}`, NAMES[l])))
    .join(" · ");
  const body = doc.sections
    .map(([heading, ...text]) => `<h2>${heading}</h2>${text.map((t) => `<p>${t}</p>`).join("")}`)
    .join("\n");
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${lang === "he" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${doc.title} · Splittel</title>
<style>
:root{color-scheme:light dark}
body{font:17px/1.6 system-ui,sans-serif;max-width:42rem;margin:0 auto;padding:1.5rem 1.25rem 4rem;background:light-dark(#f3f6f4,#0f1513);color:light-dark(#14201b,#e8efeb)}
h1{font-size:1.75rem;line-height:1.2;margin:1.5rem 0 .25rem}
h2{font-size:1.1rem;margin:1.75rem 0 .25rem}
p{margin:.4rem 0}
a{color:light-dark(#0a6b4b,#6fd8ae)}
small{color:light-dark(#54645d,#9db0a7)}
</style>
</head>
<body>
<nav><a href="/">Splittel</a> &nbsp; <small>${languages}</small></nav>
<h1>${doc.title}</h1>
<small>${DATE[lang]}</small>
<p>${doc.lead}</p>
${body}
</body>
</html>`;
}
