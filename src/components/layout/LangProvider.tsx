"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { DICTS, LANG_COOKIE, LANGS, type Dict, type Lang } from "@/lib/i18n";
import { DATE_FORMAT_COOKIE, DEFAULT_DATE_FORMAT, type DateFormat } from "@/lib/date-format";

type LangState = {
  lang: Lang;
  t: Dict;
  setLang: (l: Lang) => void;
  dateFormat: DateFormat;
  setDateFormat: (f: DateFormat) => void;
};

const LangContext = createContext<LangState>({
  lang: "fr",
  t: DICTS.fr,
  setLang: () => {},
  dateFormat: DEFAULT_DATE_FORMAT,
  setDateFormat: () => {},
});

/** Holds the UI language and date format; initial values come from the `lang` and `datefmt` cookies read on the server. */
export function LangProvider({
  initialLang,
  initialDateFormat = DEFAULT_DATE_FORMAT,
  children,
}: {
  initialLang: Lang;
  initialDateFormat?: DateFormat;
  children: ReactNode;
}) {
  const [lang, setLangState] = useState(initialLang);
  const [dateFormat, setDateFormatState] = useState(initialDateFormat);
  function setDateFormat(f: DateFormat) {
    setDateFormatState(f);
    document.cookie = `${DATE_FORMAT_COOKIE}=${f}; path=/; max-age=31536000; samesite=lax`;
  }
  function setLang(l: Lang) {
    setLangState(l);
    document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l;
  }
  return <LangContext.Provider value={{ lang, t: DICTS[lang], setLang, dateFormat, setDateFormat }}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}

/** The chosen date format, for formatDate / parseDate. */
export function useDateFormat(): DateFormat {
  return useContext(LangContext).dateFormat;
}

export function useT(): Dict {
  return useContext(LangContext).t;
}

/** "FR / EN" text switch. */
export function LangToggle() {
  const { lang, t, setLang } = useLang();
  return (
    <div role="group" aria-label={t.language} className="flex items-center text-sm font-medium">
      {LANGS.map((l, i) => (
        <span key={l} className="flex items-center">
          {i > 0 && (
            <span className="px-1 text-zinc-300 dark:text-zinc-600" aria-hidden>
              /
            </span>
          )}
          <button
            type="button"
            onClick={() => setLang(l)}
            aria-pressed={lang === l}
            lang={l}
            className={
              "rounded px-1 py-0.5 transition " +
              (lang === l ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200")
            }
          >
            {l.toUpperCase()}
          </button>
        </span>
      ))}
    </div>
  );
}
