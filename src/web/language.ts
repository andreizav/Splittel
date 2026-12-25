export const LANGUAGES = ["en", "he", "ru"] as const;
export type Language = (typeof LANGUAGES)[number];

/** The first known language of an `Accept-Language` header or a plain code; English otherwise. */
export function pickLanguage(...wanted: Array<string | undefined>): Language {
  for (const list of wanted) {
    for (const part of (list ?? "").split(",")) {
      const code = part.trim().slice(0, 2).toLowerCase().replace("iw", "he");
      const known = LANGUAGES.find((l) => l === code);
      if (known) return known;
    }
  }
  return "en";
}
