import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type Dict } from "./en";
import { ur } from "./ur";
import type { Localized } from "@/lib/site-data";

export type Lang = "en" | "ur";
export const LANG_STORAGE_KEY = "kh-lang";

/** Runs before React loads so Urdu visitors don't see a left-to-right flash. */
export const langBootScript = `try{var l=localStorage.getItem("${LANG_STORAGE_KEY}");if(l==="ur"){document.documentElement.lang="ur";document.documentElement.dir="rtl"}}catch(e){}`;

type Ctx = { lang: Lang; dir: "ltr" | "rtl"; t: Dict; setLang: (lang: Lang) => void; l: (value: Localized) => string };

const LanguageContext = createContext<Ctx | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === "ur" || saved === "en") setLangState(saved);
    } catch { /* storage unavailable */ }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
  }, [lang, ready]);

  const value = useMemo<Ctx>(() => ({
    lang,
    dir: lang === "ur" ? "rtl" : "ltr",
    t: lang === "ur" ? ur : en,
    l: (v) => v[lang] || v.en || v.ur,
    setLang: (next) => {
      setLangState(next);
      try { localStorage.setItem(LANG_STORAGE_KEY, next); } catch { /* ignore */ }
    },
  }), [lang]);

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
