import { createContext, createElement, useContext, type ReactNode } from "react";
import {
  departures as defaultDepartures,
  estimator as defaultEstimator,
  gallery as defaultGallery,
  posters as defaultPosters,
  packages as defaultPackages,
  payment as defaultPayment,
} from "./site-data";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-config";

/**
 * Editable website content.
 * Source of truth is the `site_content` table in Supabase (edited at /admin).
 * The values in site-data.ts are the built-in defaults, used for any section that
 * has not been saved yet, or if the database cannot be reached.
 */
export type SiteContent = {
  packages: typeof defaultPackages;
  departures: typeof defaultDepartures;
  estimator: typeof defaultEstimator;
  payment: typeof defaultPayment;
  gallery: typeof defaultGallery;
  posters: typeof defaultPosters;
};

export type ContentKey = keyof SiteContent;
export const CONTENT_KEYS: ContentKey[] = ["packages", "departures", "estimator", "payment", "gallery", "posters"];

export const defaultContent: SiteContent = {
  packages: defaultPackages,
  departures: defaultDepartures,
  estimator: defaultEstimator,
  payment: defaultPayment,
  gallery: defaultGallery,
  posters: defaultPosters,
};

const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Accept a saved section only if it has the right overall shape; otherwise keep the default. */
function accept<K extends ContentKey>(key: K, value: unknown): SiteContent[K] {
  const fallback = defaultContent[key];
  if (key === "packages" && isArray(value)) {
    // Drop blank feature lines (e.g. an empty last line left in the admin textbox).
    return value.map((p) =>
      isObject(p) && isArray(p["features"])
        ? { ...p, features: p["features"].filter((f) => isObject(f) && (String(f["en"] ?? "").trim() || String(f["ur"] ?? "").trim())) }
        : p,
    ) as SiteContent[K];
  }
  if (key === "packages" || key === "departures" || key === "gallery" || key === "posters") {
    return (isArray(value) ? value : fallback) as SiteContent[K];
  }
  if (!isObject(value)) return fallback;
  // Objects: keep any default fields the saved copy is missing.
  return { ...(fallback as object), ...value } as SiteContent[K];
}

export function mergeContent(rows: Array<{ key: string; value: unknown }>): SiteContent {
  const out: SiteContent = { ...defaultContent };
  for (const row of rows) {
    if ((CONTENT_KEYS as string[]).includes(row.key)) {
      const key = row.key as ContentKey;
      (out as Record<ContentKey, unknown>)[key] = accept(key, row.value);
    }
  }
  return out;
}

/** Read all content rows via the public REST API. Never throws: falls back to defaults. */
export async function fetchSiteContent(): Promise<SiteContent> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/site_content?select=key,value`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return defaultContent;
    const rows = (await res.json()) as Array<{ key: string; value: unknown }>;
    return mergeContent(rows);
  } catch {
    return defaultContent;
  }
}

const ContentContext = createContext<SiteContent>(defaultContent);

export function ContentProvider({ value, children }: { value: SiteContent | undefined; children: ReactNode }) {
  return createElement(ContentContext.Provider, { value: value ?? defaultContent }, children);
}

export function useContent(): SiteContent {
  return useContext(ContentContext);
}
