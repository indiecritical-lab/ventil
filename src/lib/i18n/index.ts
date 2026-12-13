import { en } from "./en";
import { fr } from "./fr";

/** UI language. French is the default; the choice is kept in a cookie so server-rendered pages match it. */
export type Lang = "fr" | "en";
export const LANGS: Lang[] = ["fr", "en"];
export const LANG_COOKIE = "lang";

/** Intl locale used for dates in each language. */
export const LOCALES: Record<Lang, string> = { fr: "fr-FR", en: "en-GB" };

export function parseLang(value: string | undefined | null): Lang {
  return value === "en" ? "en" : "fr";
}

export type Dict = typeof fr;

export const DICTS: Record<Lang, Dict> = { fr, en };

export function monthLabel(t: Dict, year: number, month: number): string {
  return `${t.months[month - 1]} ${year}`;
}
