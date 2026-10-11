import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "./supabase";
import { mergeContent, type ContentKey, type SiteContent } from "./content";

/**
 * Website content for the admin, loaded from the `site_content` table.
 *
 * Safety rules (audit 2026-10-12, P0-1):
 *  - A failed load is never turned into editable content. Before the first successful load the status is
 *    "loading" or "error" and `content` stays null, so editors can't open on built-in sample content.
 *  - Saving is refused unless the content has loaded.
 *  - A refresh that fails keeps the content already on screen (status stays "ready", `error` is set).
 *  - A slower, older response never overwrites a newer one.
 *  - Before saving, the section's `updated_at` is compared with the one we loaded. If it changed somewhere else,
 *    the save is refused with reason "conflict" instead of silently overwriting the newer version.
 */
export type ContentStatus = "loading" | "ready" | "error";
export type SaveResult =
  { ok: true } | { ok: false; reason: "not_loaded" | "conflict" | "error"; message?: string };

export function useSiteContent() {
  const [content, setContent] = useState<SiteContent | null>(null);
  const [savedAt, setSavedAt] = useState<Partial<Record<ContentKey, string>>>({});
  const [status, setStatus] = useState<ContentStatus>("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const statusRef = useRef<ContentStatus>("loading");
  const savedAtRef = useRef<Partial<Record<ContentKey, string>>>({});

  const setBoth = (s: ContentStatus) => {
    statusRef.current = s;
    setStatus(s);
  };

  const load = useCallback(async (): Promise<boolean> => {
    const id = ++request.current;
    setBusy(true);
    const { data, error: err } = await getSupabase()
      .from("site_content")
      .select("key,value,updated_at");
    if (id !== request.current) return false; // a newer request has started; ignore this answer
    setBusy(false);
    if (err) {
      setError(err.message || "Network error");
      if (statusRef.current !== "ready") setBoth("error");
      return false;
    }
    const rows = (data ?? []) as Array<{ key: string; value: unknown; updated_at: string }>;
    const stamps = Object.fromEntries(rows.map((r) => [r.key, r.updated_at])) as Partial<
      Record<ContentKey, string>
    >;
    savedAtRef.current = stamps;
    setSavedAt(stamps);
    setContent(mergeContent(rows));
    setError("");
    setBoth("ready");
    return true;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(
    async <K extends ContentKey>(key: K, value: SiteContent[K]): Promise<SaveResult> => {
      if (statusRef.current !== "ready") return { ok: false, reason: "not_loaded" };
      const sb = getSupabase();
      const current = await sb
        .from("site_content")
        .select("updated_at")
        .eq("key", key)
        .maybeSingle();
      if (current.error) return { ok: false, reason: "error", message: current.error.message };
      const known = savedAtRef.current[key] ?? null;
      const onServer = (current.data as { updated_at?: string } | null)?.updated_at ?? null;
      if (onServer !== known) return { ok: false, reason: "conflict" };
      const res = await sb
        .from("site_content")
        .upsert({ key, value }, { onConflict: "key" })
        .select("updated_at")
        .single();
      if (res.error) return { ok: false, reason: "error", message: res.error.message };
      const stamp =
        (res.data as { updated_at?: string } | null)?.updated_at ?? new Date().toISOString();
      savedAtRef.current = { ...savedAtRef.current, [key]: stamp };
      setSavedAt(savedAtRef.current);
      setContent((c) => (c ? { ...c, [key]: value } : c));
      return { ok: true };
    },
    [],
  );

  return { content, savedAt, status, error, busy, load, save };
}
