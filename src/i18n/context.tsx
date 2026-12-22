import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { en, type Dict } from "./en";
import { ur } from "./ur";
import type { Localized } from "@/lib/site-data";
import { langOfHref, langPath, publicPaths, type SiteLang } from "@/lib/site-paths";

export type Lang = SiteLang;
export const dicts: Record<Lang, Dict> = { en, ur };
export const LANG_STORAGE_KEY = "kh-lang";
/** Sent on window just before the page is loaded again in the other language. */
export const LANG_SWITCH_EVENT = "kh-lang-switch";

/**
 * Runs before the page is drawn: a visitor who chose Urdu earlier and opens an English address goes straight to the
 * Urdu one. The other way round nothing happens, so a shared /ur link always opens in Urdu.
 */
export const langBootScript = `try{var p=location.pathname.replace(/(.)\\/$/,"$1");if(localStorage.getItem("${LANG_STORAGE_KEY}")==="ur"&&${JSON.stringify(publicPaths)}.indexOf(p)>=0)location.replace((p==="/"?"/ur":"/ur"+p)+location.search+location.hash)}catch(e){}`;

type Ctx = { lang: Lang; dir: "ltr" | "rtl"; t: Dict; hrefFor: (lang: Lang) => string; rememberLang: (lang: Lang) => void; l: (value: Localized) => string };

const LanguageContext = createContext<Ctx | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  // The address decides the language, on the server too, so search engines get each page in both languages.
  const lang = useRouterState({ select: (s) => langOfHref(s.location.publicHref) });
  const href = useRouterState({ select: (s) => s.location.href });

  const value = useMemo<Ctx>(() => ({
    lang,
    dir: lang === "ur" ? "rtl" : "ltr",
    t: dicts[lang],
    l: (v) => v[lang] || v.en || v.ur,
    // The same page in another language, without the #place: the server never sees it (LanguageToggle adds it).
    hrefFor: (next) => {
      const [, path = "/", rest = ""] = /^([^?#]*)([^#]*)/.exec(href) ?? [];
      return langPath(path, next) + rest;
    },
    rememberLang: (next) => {
      try { localStorage.setItem(LANG_STORAGE_KEY, next); } catch { /* storage unavailable */ }
      window.dispatchEvent(new Event(LANG_SWITCH_EVENT));
    },
  }), [lang, href]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useI18n must be used inside LanguageProvider");
  return ctx;
}

/** Replace {name} placeholders. */
export function fmt(text: string, vars: Record<string, string | number>) {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ""));
}

/** Keeps phone numbers, licence numbers, emails and prices left-to-right inside Urdu text. */
export function Ltr({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <bdi dir="ltr" className={`ltr-text ${className}`}>{children}</bdi>;
}
