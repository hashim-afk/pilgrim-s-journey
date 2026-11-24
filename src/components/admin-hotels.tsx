import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Bus, ExternalLink, Hotel, ImagePlus, Pencil, Plus, RefreshCw, Replace, Save, Star, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { GALLERY_BUCKET, getSupabase } from "@/lib/supabase";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { ImageReadError, MAX_INPUT_BYTES, prepareImage } from "@/lib/image-resize";
import {
  CATEGORY_LABELS, HOTEL_CATEGORIES, HOTEL_CITIES, HOTEL_COLUMNS, HOTEL_IMAGE_TYPES, MAX_HOTEL_IMAGES, coverOf, hotelImagePath, hotelsIn, normaliseHotel, parseDistance,
  type HotelCategory, type HotelCity, type HotelImage, type SiteHotel,
} from "@/lib/hotels";
import { HOTEL_DRAFT_KEY, initialHotelDraft, isHotelDraftDirty, newPhotoCount, type DraftPhoto, type HotelDraft } from "@/lib/hotel-draft";
import { DraftStore } from "@/components/admin-drafts";
import { ConfirmDialog } from "@/components/admin-kit";
import { MoreMenu } from "@/components/admin-ui";
import { evaluateRemoval, splitOwned, stillUnused, type RemovalOutcome } from "@/lib/hotel-files";
import { writeOutcomeUnknown, type WriteReply } from "@/lib/write-outcome";
import { duplicateKind, planRetry, sameVersion, type FenceResult } from "@/lib/hotel-cleanup";

const cityName = (t: AdminDict, c: HotelCity) => (c === "makkah" ? t.htMakkah : t.htMadina);

/**
 * Remove photo files of one hotel (I16). Only files directly inside hotels/<hotelId>/ are ever sent to storage;
 * anything else in the list (the Hotels page photo, Gallery pictures, another hotel's files) is left alone. The
 * result is judged by what storage says it actually removed, not by the absence of an error.
 */
async function removeHotelFiles(hotelId: string, paths: string[]): Promise<RemovalOutcome> {
  const { owned } = splitOwned(hotelId, paths);
  if (!owned.length) return { removed: [], remaining: [], error: null };
  try {
    const { data, error } = await getSupabase().storage.from(GALLERY_BUCKET).remove(owned);
    return evaluateRemoval(owned, data, error ? error.message : null);
  } catch (err) {
    return evaluateRemoval(owned, null, err instanceof Error ? err.message : String(err));
  }
}

/** The hotel as stored now (its photos and version), null when it no longer exists, or the error when that can't be told. */
async function currentHotelImages(hotelId: string): Promise<{ row: { images?: unknown; updated_at?: unknown } | null; error: string | null }> {
  try {
    const { data, error } = await getSupabase().from("site_hotels").select("id, images, updated_at").eq("id", hotelId);
    if (error) return { row: null, error: error.message };
    return { row: (data?.[0] as { images?: unknown; updated_at?: unknown } | undefined) ?? null, error: null };
  } catch (err) {
    return { row: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Removes only the files the hotel's current record does not use. If that can't be checked, nothing is removed.
 * Only for files no unanswered save can still start to use: a definitely failed save's own uploads, and photos replaced
 * by a save that just succeeded (its new version already stops every older save). Everything else goes through the
 * fence (fenceHotel) in "Try again".
 */
async function removeUnusedHotelFiles(hotelId: string, paths: string[]): Promise<RemovalOutcome> {
  const { owned } = splitOwned(hotelId, paths);
  if (!owned.length) return { removed: [], remaining: [], error: null };
  const now = await currentHotelImages(hotelId);
  if (now.error) return { removed: [], remaining: owned, error: now.error };
  const unused = stillUnused(owned, now.row);
  const out = await removeHotelFiles(hotelId, unused);
  return out;
}

/**
 * The clean-up fence (F1). Reads the hotel, then writes its own cover back to it, but only if it is still at the version
 * just read. That write gives the hotel a new version, and every save is guarded by the version its form was opened
 * from, so after it no save still on its way (an unanswered one) can be applied any more: the photo list it returns
 * is final for all of them. If anything about it fails or is uncertain, the fence is not established.
 * Proven against PostgreSQL in supabase/tests/hotel_fence.test.sh.
 */
async function fenceHotel(hotelId: string): Promise<FenceResult> {
  try {
    const read = await getSupabase().from("site_hotels").select("id, cover, updated_at").eq("id", hotelId);
    if (read.error) return { state: "failed", reason: read.error.message };
    const row = read.data?.[0] as { cover?: unknown; updated_at?: unknown } | undefined;
    if (!row) return { state: "absent" };
    if (typeof row.updated_at !== "string") return { state: "failed", reason: null };
    const write = await getSupabase().from("site_hotels").update({ cover: (row.cover as string | null | undefined) ?? null })
      .eq("id", hotelId).eq("updated_at", row.updated_at).select("id, images");
    if (write.error) return { state: "failed", reason: write.error.message };
    const fenced = (write.data ?? []).filter((r) => (r as { id?: unknown }).id === hotelId);
    if (fenced.length !== 1) return { state: "failed", reason: null }; // changed meanwhile: try again later
    return { state: "fenced", images: (fenced[0] as { images?: unknown }).images };
  } catch (err) {
    return { state: "failed", reason: err instanceof Error ? err.message : String(err) };
  }
}

/* ------------------------------------------------------------------ */
/* Photo files still to remove (kept while the admin is open)          */
/* ------------------------------------------------------------------ */
/** `uncertainInsert`: files a NEW hotel's unanswered save uploaded; kept until that hotel is found (see planRetry). */
type Leftover = { hotelId: string; hotelName: string; paths: string[]; uncertainInsert: string[] };

/** Kept in memory for this admin visit (it survives switching sections, not a page reload). */
const leftovers = (() => {
  let list: Leftover[] = [];
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  return {
    get: () => list,
    subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
    add(e: { hotelId: string; hotelName: string; paths: string[]; uncertainInsert?: boolean }) {
      const { owned } = splitOwned(e.hotelId, e.paths);
      if (!owned.length) return;
      const pending = e.uncertainInsert ? owned : [];
      const same = list.find((x) => x.hotelId === e.hotelId);
      list = same
        ? list.map((x) => (x === same ? { ...x, hotelName: e.hotelName, paths: [...new Set([...x.paths, ...owned])], uncertainInsert: [...new Set([...x.uncertainInsert, ...pending])] } : x))
        : [...list, { hotelId: e.hotelId, hotelName: e.hotelName, paths: owned, uncertainInsert: pending }];
      emit();
    },
    /** Replaces one hotel's remaining files (an empty list drops the entry). */
    set(hotelId: string, paths: string[]) {
      list = list.flatMap((x) => (x.hotelId !== hotelId ? [x] : paths.length ? [{ ...x, paths, uncertainInsert: x.uncertainInsert.filter((p) => paths.includes(p)) }] : []));
      emit();
    },
  };
})();

function useLeftovers() {
  return useSyncExternalStore(leftovers.subscribe, leftovers.get, leftovers.get);
}

function LeftoverFiles() {
  const { t } = useAdminI18n();
  const list = useLeftovers();
  const [busy, setBusy] = useState(false);
  if (!list.length) return null;
  async function retry() {
    setBusy(true);
    let stuck = 0;
    let waiting = 0;
    let inUse = 0;
    let problem: string | null = null;
    for (const e of leftovers.get()) {
      // Nothing is removed without the fence: it decides what no save, answered or not, can still use (F1).
      const fence = await fenceHotel(e.hotelId);
      const plan = planRetry(e.paths, e.uncertainInsert, fence);
      if (fence.state === "failed" && !problem) problem = fence.reason ?? t.htCleanupChanged;
      const out = await removeHotelFiles(e.hotelId, plan.remove);
      if (out.error && !problem) problem = out.error;
      // Still listed: what couldn't be fenced, what may still be used by an unanswered new hotel, what storage kept.
      const still = [...plan.keep, ...plan.waiting, ...out.remaining];
      leftovers.set(e.hotelId, still);
      stuck += plan.keep.length + out.remaining.length;
      waiting += plan.waiting.length;
      inUse += plan.inUse.length;
    }
    setBusy(false);
    if (waiting > 0) toast.warning(fill(t.htCleanupWaitInsert, { n: waiting }), { duration: 15000 });
    if (stuck > 0) toast.error(fill(t.htCleanupStill, { n: stuck }) + (problem ? ` (${problem})` : ""));
    else if (waiting === 0 && inUse > 0) toast.success(fill(t.htCleanupInUse, { n: inUse }));
    else if (waiting === 0) toast.success(t.htCleanupDone);
  }
  return (
    <section aria-label={t.htCleanupTitle} className="rounded-lg border border-amber-500/50 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
      <h2 className="font-semibold">{t.htCleanupTitle}</h2>
      <p className="mt-1">{t.htCleanupNote}</p>
      <ul className="mt-2 space-y-1">
        {list.map((e) => (
          <li key={e.hotelId}>
            <details>
              <summary className="cursor-pointer">
                {/* Only the hotel name is kept left-to-right, so the Urdu sentence around it reads correctly. */}
                {fill(t.htCleanupItem, { n: e.paths.length }).split("{name}").flatMap((part, i) => (i ? [<bdi key={i} dir="ltr">{e.hotelName}</bdi>, part] : [part]))}
              </summary>
              <ul className="ms-5 mt-1 list-disc break-all font-mono text-xs" dir="ltr">
                {e.paths.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      <Button className="mt-3" variant="outline" size="sm" disabled={busy} onClick={() => void retry()}><RefreshCw /> {t.htRetry}</Button>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */
export function HotelsTab() {
  const { t } = useAdminI18n();
  const [hotels, setHotels] = useState<SiteHotel[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const drafts = useContext(DraftStore);
  // An unfinished add / edit kept from an earlier visit opens again straight away (I19).
  const [editing, setEditing] = useState<{ draft: HotelDraft; restored: boolean; n: number } | null>(() => {
    const kept = drafts.get(HOTEL_DRAFT_KEY) as HotelDraft | undefined;
    return kept ? { draft: kept, restored: true, n: 0 } : null;
  });
  const open = (hotel: SiteHotel | null) => setEditing({ draft: newHotelDraft(hotel), restored: false, n: Date.now() });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    const { data, error } = await getSupabase().from("site_hotels").select(HOTEL_COLUMNS).order("city").order("sort_order").order("name");
    if (error) { setLoadError(error.message); setHotels((h) => h ?? []); return; }
    setHotels((data ?? []).map((r) => normaliseHotel(r as Record<string, unknown>)));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function remove(h: SiteHotel) {
    setBusy(true);
    // The record goes first, and only a confirmed deletion of exactly this row lets any photo file be touched (I16).
    // Three outcomes: confirmed (exactly this row deleted, or gone when re-checked), definitely failed (the database
    // answered with an error, or deleted no row: nothing changed), or unknown (no answer from the database).
    let reply: (WriteReply & { error: { message: string; code?: string | null } | null }) | null = null;
    let deleted = 0;
    let deletedPaths: string[] = [];
    try {
      const res = await getSupabase().from("site_hotels").delete().eq("id", h.id).select("id, images");
      reply = res;
      if (!res.error) {
        const rows = (res.data ?? []).filter((r) => (r as { id?: unknown }).id === h.id);
        deleted = rows.length;
        // F5: the photo list of the record actually deleted (as returned by the delete), if it is a proper list.
        const images = rows.length === 1 ? (rows[0] as { images?: unknown }).images : undefined;
        if (Array.isArray(images)) deletedPaths = images.flatMap((i) => (i && typeof i === "object" && typeof (i as { path?: unknown }).path === "string" ? [(i as { path: string }).path] : []));
      }
    } catch {
      reply = null; // no answer at all
    }
    let gone = !!reply && !reply.error && deleted === 1;
    let unknown = false;
    if (!reply || reply.error) {
      if (writeOutcomeUnknown(reply)) {
        // The delete may or may not have happened. Only a successful re-check that finds no record settles it.
        const now = await currentHotelImages(h.id);
        if (!now.error && now.row === null) gone = true;
        else unknown = true;
      }
    }
    if (unknown) {
      toast.warning(fill(t.htDeleteUnknown, { name: h.name }), { duration: 15000 });
    } else if (!gone && reply?.error) {
      toast.error(fill(t.htDeleteFailed, { name: h.name, msg: reply.error.message }));
    } else if (!gone) {
      toast.error(fill(t.htDeleteNoRow, { name: h.name }));
    } else {
      // The deleted record's own photo list, plus the one shown in the list (both only inside this hotel's folder).
      const out = await removeHotelFiles(h.id, [...new Set([...deletedPaths, ...h.images.map((i) => i.path)])]);
      if (out.remaining.length) {
        leftovers.add({ hotelId: h.id, hotelName: h.name, paths: out.remaining });
        toast.warning(fill(t.htDeletedFilesLeft, { name: h.name, n: out.remaining.length }));
      } else {
        toast.success(fill(t.htDeleted, { name: h.name }));
      }
    }
    setBusy(false);
    setConfirming(null);
    await load();
  }

  /**
   * After a save conflict or an unknown save outcome: drop the form's draft and open the hotel as it is stored now.
   * "error": it couldn't be loaded (the form stays). "missing": a new hotel that was never saved (the form stays, so
   * nothing typed is lost). "opened": the latest version is open, or the hotel no longer exists and the form closed.
   */
  async function openLatest(hotelId: string, isNew: boolean): Promise<"opened" | "missing" | "error"> {
    const { data, error } = await getSupabase().from("site_hotels").select(HOTEL_COLUMNS).eq("id", hotelId);
    if (error) { toast.error(fill(t.htLoadError, { msg: error.message })); return "error"; }
    const row = data?.[0] as Record<string, unknown> | undefined;
    if (!row && isNew) return "missing";
    drafts.delete(HOTEL_DRAFT_KEY);
    if (!row) {
      toast.error(fill(t.htSaveError, { msg: t.htSaveNoRow }));
      setEditing(null);
    } else {
      setEditing({ draft: newHotelDraft(normaliseHotel(row)), restored: false, n: Date.now() });
    }
    await load();
    return "opened";
  }

  if (editing) {
    return <HotelForm key={editing.n} initial={editing.draft} restored={editing.restored} all={hotels ?? []}
      onLatest={openLatest}
      onDone={async (saved) => { setEditing(null); if (saved) await load(); window.scrollTo({ top: 0 }); }} />;
  }

  const askingFor = confirming ? hotels?.find((h) => h.id === confirming) ?? null : null;
  return (
    <div className="space-y-5 pb-24">
      {/* D2: one confirmation dialog for the whole list, Keep it first and focused; it closes when the delete is done. */}
      <ConfirmDialog open={!!askingFor} onOpenChange={(o) => { if (!o && !busy) setConfirming(null); }} title={t.htDeleteTitle}
        body={askingFor ? fill(t.htDeleteConfirm, { name: askingFor.name }) : ""} confirmLabel={t.htDeleteYes} keepLabel={t.galKeep}
        onConfirm={async () => { if (askingFor) await remove(askingFor); return false; }} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="kh-h2 flex items-center gap-2"><Hotel className="h-6 w-6 text-secondary" aria-hidden="true" /> {t.htTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.htHelp}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><a href="/hotels" target="_blank" rel="noreferrer"><ExternalLink /> {t.htViewPage}</a></Button>
          <Button variant="gold" onClick={() => open(null)}><Plus /> {t.htAdd}</Button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span>{fill(t.htLoadError, { msg: loadError })}</span>
          <Button variant="outline" size="sm" onClick={() => void load()}><RefreshCw /> {t.htRetry}</Button>
        </div>
      )}
      <LeftoverFiles />
      {hotels === null && <p role="status" className="text-muted-foreground">{t.loading}</p>}
      {hotels && !loadError && hotels.length === 0 && <div className="rounded-lg border border-border bg-card p-6 text-muted-foreground shadow-sm">{t.htEmpty}</div>}

      {hotels && hotels.length > 0 && HOTEL_CITIES.map((c) => {
        const list = hotelsIn(hotels, c);
        if (!list.length) return null;
        return (
          <section key={c} aria-labelledby={`ht-city-${c}`} className="space-y-3">
            <h2 id={`ht-city-${c}`} className="flex items-baseline gap-2 font-display text-xl">{cityName(t, c)} <span className="text-sm font-normal text-muted-foreground">{fill(t.htCount, { n: list.length })}</span></h2>
            {/* Computer: table */}
            <div className="relative hidden overflow-x-auto rounded-lg border border-border bg-card shadow-sm md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-start text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t.htColName}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t.htColCity}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t.htColCategory}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t.htColDistance}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t.htColShuttle}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t.htColPhoto}</th>
                    <th scope="col" className="px-4 py-3 text-end"><span className="sr-only">{t.htColActions}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((h) => (
                    <tr key={h.id} className="border-t border-border align-middle">
                      <td className="px-4 py-3"><div className="flex items-center gap-3"><Thumb hotel={h} /><span dir="ltr" className="font-semibold">{h.name}</span></div></td>
                      <td className="px-4 py-3">{cityName(t, h.city)}</td>
                      <td className="px-4 py-3">{CATEGORY_LABELS[h.category]}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{h.distance_m !== null ? <Metres m={h.distance_m} /> : <span className="text-muted-foreground">{t.htNoDistance}</span>}</td>
                      <td className="px-4 py-3">{h.shuttle ? <span className="inline-flex items-center gap-1 font-semibold text-primary"><Bus className="h-4 w-4 text-secondary" aria-hidden="true" />{t.htYes}</span> : t.htNo}</td>
                      <td className="px-4 py-3"><PhotoStatus hotel={h} /></td>
                      <td className="px-4 py-3"><RowActions hotel={h} confirming={confirming === h.id} busy={busy} onEdit={() => open(h)} onAsk={() => setConfirming(h.id)} onCancel={() => setConfirming(null)} onDelete={() => void remove(h)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Phone: cards */}
            <ul className="grid gap-3 md:hidden">
              {list.map((h) => (
                <li key={h.id} className="rounded-lg border border-border bg-card p-4 shadow-sm">
                  <div className="flex items-start gap-3">
                    <Thumb hotel={h} />
                    <div className="min-w-0 flex-1">
                      <p dir="ltr" className="break-words text-start font-semibold">{h.name}</p>
                      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                        <dt className="text-muted-foreground">{t.htColCategory}</dt><dd>{CATEGORY_LABELS[h.category]}</dd>
                        <dt className="text-muted-foreground">{t.htColDistance}</dt><dd>{h.distance_m !== null ? <Metres m={h.distance_m} /> : t.htNoDistance}</dd>
                        <dt className="text-muted-foreground">{t.htColShuttle}</dt><dd>{h.shuttle ? t.htYes : t.htNo}</dd>
                        <dt className="text-muted-foreground">{t.htColPhoto}</dt><dd><PhotoStatus hotel={h} /></dd>
                      </dl>
                    </div>
                  </div>
                  <div className="mt-3 border-t border-border pt-3">
                    <RowActions hotel={h} confirming={confirming === h.id} busy={busy} onEdit={() => open(h)} onAsk={() => setConfirming(h.id)} onCancel={() => setConfirming(null)} onDelete={() => void remove(h)} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** "1,100 m" — the number stays left-to-right inside Urdu text. */
function Metres({ m }: { m: number }) {
  const { t } = useAdminI18n();
  const [before = "", after = ""] = t.htMetres.split("{m}");
  return <span className="whitespace-nowrap">{before}<bdi dir="ltr">{m.toLocaleString("en-US")}</bdi>{after}</span>;
}

function Thumb({ hotel }: { hotel: SiteHotel }) {
  const cover = coverOf(hotel);
  return cover
    ? <img src={cover.url} alt="" loading="lazy" className="h-12 w-16 shrink-0 rounded object-cover" />
    : <span aria-hidden="true" className="flex h-12 w-16 shrink-0 items-center justify-center rounded bg-muted"><Hotel className="h-5 w-5 text-primary/30" /></span>;
}

function PhotoStatus({ hotel }: { hotel: SiteHotel }) {
  const { t } = useAdminI18n();
  const n = hotel.images.length;
  if (!n) return <span className="text-muted-foreground">{t.htPhotoNone}</span>;
  if (!coverOf(hotel)) return <span className="text-amber-800">{fill(t.htPhotoNoCover, { n })}</span>;
  return <span className="text-success">{fill(t.htPhotoCover, { n })}</span>;
}

function RowActions({ hotel, onEdit, onAsk }: { hotel: SiteHotel; confirming?: boolean; busy?: boolean; onEdit: () => void; onAsk: () => void; onCancel?: () => void; onDelete?: () => void }) {
  const { t } = useAdminI18n();
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <Button variant="outline" size="sm" onClick={onEdit} aria-label={`${t.htEdit}: ${hotel.name}`}><Pencil /> {t.htEdit}</Button>
      {/* Delete sits in its own menu, away from Edit (UX audit); it still asks first. */}
      <MoreMenu size="icon" label={`${t.uiMore}: ${hotel.name}`} actions={[{ label: t.htDelete, icon: <Trash2 className="h-4 w-4" />, onSelect: onAsk, danger: true }]} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit form                                                     */
/* ------------------------------------------------------------------ */
let keySeq = 0;
const nextKey = () => `p${++keySeq}`;
const newHotelDraft = (hotel: SiteHotel | null) => initialHotelDraft(hotel, () => crypto.randomUUID(), nextKey);

/**
 * The whole form is one HotelDraft. While it differs from the saved hotel it is also kept in the dashboard's
 * DraftStore, so switching to another section and back shows it again, and the browser warns before the page is
 * closed or reloaded (I19). Back and Cancel ask in the page before throwing changes away.
 */
function HotelForm({ initial, restored, all, onDone, onLatest }: { initial: HotelDraft; restored: boolean; all: SiteHotel[]; onDone: (saved: boolean) => void | Promise<void>; onLatest: (hotelId: string, isNew: boolean) => Promise<"opened" | "missing" | "error"> }) {
  const { t } = useAdminI18n();
  const drafts = useContext(DraftStore);
  const [d, setD] = useState<HotelDraft>(initial);
  const { hotel, id, name, city, category, distance, shuttle, photos, coverKey } = d;
  const isNew = !hotel;
  const set = (patch: Partial<HotelDraft>) => setD((x) => ({ ...x, ...patch }));
  const [errors, setErrors] = useState<Partial<Record<"name" | "city" | "distance", string | undefined>>>({});
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);
  const [preparing, setPreparing] = useState<{ i: number; n: number } | null>(null);
  const [saving, setSaving] = useState(false);
  /** Saving is blocked after a conflict (someone else saved first) or when it's unknown whether the last save went through. */
  const [blocked, setBlocked] = useState<"conflict" | "stale" | "unknown" | "exists" | null>(null);
  const [askLeave, setAskLeave] = useState(false);
  const replaceInput = useRef<HTMLInputElement | null>(null);
  const replacing = useRef<string | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const finished = useRef(false);
  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  // The question takes focus, so keyboard and screen-reader users land on the safe choice ("Keep editing").
  useEffect(() => { if (askLeave) keepEditingRef.current?.focus(); }, [askLeave]);

  // Previews for photos picked but not uploaded yet. Made from the kept file each time the form opens, and freed
  // when it closes, so a draft brought back after switching sections still shows its photos.
  const [previews, setPreviews] = useState<Record<string, string>>({});
  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const p of photos) if (p.kind === "new") urls[p.key] = URL.createObjectURL(p.blob);
    setPreviews(urls);
    return () => { for (const u of Object.values(urls)) URL.revokeObjectURL(u); };
  }, [photos]);
  useEffect(() => { nameRef.current?.focus(); }, []);

  const dirty = isHotelDraftDirty(d);
  useEffect(() => {
    if (finished.current) return;
    if (dirty) drafts.set(HOTEL_DRAFT_KEY, d); else drafts.delete(HOTEL_DRAFT_KEY);
  }, [d, dirty, drafts]);

  /** Close the form for good: the draft is dropped (after a save, or when the user chose to leave without saving). */
  function finish(saved: boolean) {
    finished.current = true;
    drafts.delete(HOTEL_DRAFT_KEY);
    void onDone(saved);
  }
  const askedFrom = useRef<HTMLElement | null>(null);
  function leave() {
    if (dirty) { askedFrom.current = document.activeElement as HTMLElement | null; setAskLeave(true); return; }
    finish(false);
  }
  /** "Keep editing": close the question and put focus back where the user was. */
  function stay() {
    setAskLeave(false);
    requestAnimationFrame(() => askedFrom.current?.focus());
  }

  /** "Load the latest version": this form's draft is replaced by the hotel as it is stored now. */
  async function latest() {
    const r = await onLatest(id, isNew);
    if (r === "missing") {
      // A new hotel whose save turned out not to have gone through: keep everything typed so it can be saved again.
      setBlocked(null);
      toast.info(fill(t.htNotSavedRetry, { name: name.trim() || t.htThisHotel }));
    }
  }

  /** Check, shrink and keep picked files; nothing is uploaded until Save. */
  async function pick(files: FileList | null, replaceKey: string | null) {
    if (!files?.length) return;
    const list = Array.from(replaceKey ? [files[0]!] : files);
    const room = MAX_HOTEL_IMAGES - photos.length + (replaceKey ? 1 : 0);
    const problems: string[] = [];
    const added: DraftPhoto[] = [];
    for (const [i, file] of list.entries()) {
      if (added.length >= room) { problems.push(fill(t.htTooMany, { n: MAX_HOTEL_IMAGES })); break; }
      setPreparing({ i: i + 1, n: list.length });
      if (!HOTEL_IMAGE_TYPES.includes(file.type)) { problems.push(fill(t.galBadType, { name: file.name })); continue; }
      if (file.size > MAX_INPUT_BYTES) { problems.push(fill(t.tooBig, { name: file.name })); continue; }
      try {
        const img = await prepareImage(file);
        added.push({ key: nextKey(), kind: "new", blob: img.blob, type: img.type, name: img.name });
      } catch (err) {
        problems.push(err instanceof ImageReadError ? fill(t.notImage, { name: file.name }) : `${file.name}: ${String(err)}`);
      }
    }
    setPreparing(null);
    setPhotoErrors(problems);
    if (!added.length) return;
    if (replaceKey) {
      const fresh = added[0]!;
      setD((x) => ({
        ...x,
        photos: x.photos.map((p) => (p.key === replaceKey ? fresh : p)),
        coverKey: x.coverKey === replaceKey || x.coverKey === null ? fresh.key : x.coverKey,
      }));
    } else {
      setD((x) => ({ ...x, photos: [...x.photos, ...added], coverKey: x.coverKey ?? added[0]!.key }));
    }
  }

  function removePhoto(key: string) {
    setD((x) => {
      const next = x.photos.filter((p) => p.key !== key);
      return { ...x, photos: next, coverKey: x.coverKey === key ? next[0]?.key ?? null : x.coverKey };
    });
  }

  function validate() {
    const e: typeof errors = {};
    const n = name.trim();
    if (!n) e.name = t.htNeedName;
    if (!city) e.city = t.htNeedCity;
    const dist = parseDistance(distance);
    if (!dist.ok) e.distance = { number: t.htDistNumber, positive: t.htDistPositive, whole: t.htDistWhole, tooFar: t.htDistTooFar }[dist.error];
    if (n && city && all.some((h) => h.id !== id && h.city === city && h.name.trim().toLowerCase() === n.toLowerCase())) e.name = fill(t.htDuplicate, { name: n, city: cityName(t, city) });
    setErrors(e);
    return { ok: Object.keys(e).length === 0, distance: dist.ok ? dist.value : null };
  }

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const v = validate();
    if (!v.ok || !city) { toast.error(t.htFixErrors); return; }
    if (blocked) return;
    setSaving(true);
    const supabase = getSupabase();
    const uploaded: string[] = [];
    /** How the save failed: "failed" = definitely not saved; "conflict" = a newer version exists; "unknown" = no answer. */
    // "stale" = no row matched this form's version and it couldn't be checked whether the hotel was changed or deleted.
    // "refused" = the database changed no row although the hotel is still at this form's version (e.g. no permission).
    // "exists" = a new hotel's id is already taken: an earlier attempt of this same save arrived after all.
    let failure: "failed" | "conflict" | "stale" | "unknown" | "refused" | "exists" = "failed";
    const images: HotelImage[] = [];
    let coverPath: string | null = null;
    try {
      for (const p of photos) {
        let img: HotelImage;
        if (p.kind === "stored") img = p.img;
        else {
          const path = hotelImagePath(id, p.name);
          const { error } = await supabase.storage.from(GALLERY_BUCKET).upload(path, p.blob, { contentType: p.type, upsert: false });
          if (error) throw new Error(`${p.name}: ${error.message}`);
          uploaded.push(path);
          img = { path, url: supabase.storage.from(GALLERY_BUCKET).getPublicUrl(path).data.publicUrl };
        }
        images.push(img);
        if (p.key === coverKey) coverPath = img.path;
      }
      if (!coverPath && images[0]) coverPath = images[0].path;
      const row = { name: name.trim(), city, category, distance_m: v.distance, shuttle, images, cover: coverPath };
      let res;
      failure = "unknown"; // from here until an answer arrives, the database may have applied the write
      if (isNew) {
        const order = Math.max(0, ...all.filter((h) => h.city === city).map((h) => h.sort_order)) + 1;
        res = await supabase.from("site_hotels").insert({ id, ...row, sort_order: order }).select("id");
      } else {
        // Moving to the other city puts it at the end of that list.
        const extra = hotel && hotel.city !== city ? { sort_order: Math.max(0, ...all.filter((h) => h.city === city).map((h) => h.sort_order)) + 1 } : {};
        // Only the version this form was opened from may be overwritten: updated_at changes on every save (database
        // trigger), so if someone else saved in the meantime no row matches and nothing is written.
        res = await supabase.from("site_hotels").update({ ...row, ...extra }).eq("id", id).eq("updated_at", hotel!.updated_at).select("id");
      }
      const { data, error } = res;
      if (error) {
        if (writeOutcomeUnknown(res)) throw new Error(error.message);
        failure = "failed";
        if (error.code === "23505") {
          const kind = duplicateKind(error);
          if (kind === "listing") throw new Error(fill(t.htDuplicate, { name: row.name, city: cityName(t, city) }));
          if (kind === "id") { failure = "exists"; throw new Error(error.message); }
        }
        throw new Error(error.message);
      }
      failure = "failed";
      // Exactly this one row must have been written. None: the hotel is gone, or a newer version exists.
      if ((data ?? []).filter((r) => (r as { id?: unknown }).id === id).length !== 1) {
        if (!isNew) {
          const now = await currentHotelImages(id);
          if (now.error) { failure = "stale"; throw new Error(t.htSaveNoRow); }
          // Still at this form's version: nobody else changed it, the database just didn't apply the change (F2).
          if (now.row && typeof now.row.updated_at === "string" && sameVersion(now.row.updated_at, hotel!.updated_at)) { failure = "refused"; throw new Error(t.htSaveNoRow); }
          if (now.row) { failure = "conflict"; throw new Error(t.htSaveNoRow); }
        }
        throw new Error(t.htSaveNoRow);
      }
    } catch (err) {
      setSaving(false);
      const who = hotel?.name ?? name.trim();
      if (failure === "unknown") {
        // The save may still have gone through and be using the new photos: don't remove them now. They're listed,
        // and "Try again" removes only the ones the record turns out not to use.
        setBlocked("unknown");
        toast.warning(fill(t.htSaveUnknown, { name: who }), { duration: 15000 });
        if (uploaded.length) leftovers.add({ hotelId: id, hotelName: who || t.htThisHotel, paths: uploaded, uncertainInsert: isNew });
        return;
      }
      if (failure === "conflict" || failure === "stale" || failure === "exists") {
        setBlocked(failure);
        toast.error(fill({ conflict: t.htSaveConflict, stale: t.htSaveStale, exists: t.htSaveExists }[failure], { name: who }), { duration: 15000 });
      } else if (failure === "refused") {
        toast.error(fill(t.htSaveRefused, { name: who }), { duration: 15000 });
      } else {
        toast.error(fill(t.htSaveError, { msg: err instanceof Error ? err.message : String(err) }));
      }
      // Definitely not saved: remove what this save had just uploaded, but only files the current record doesn't use.
      if (uploaded.length) {
        const out = await removeUnusedHotelFiles(id, uploaded);
        if (out.remaining.length) {
          leftovers.add({ hotelId: id, hotelName: name.trim() || hotel?.name || t.htThisHotel, paths: out.remaining });
          toast.warning(fill(t.htFailedUploadsLeft, { n: out.remaining.length }));
        }
      }
      return;
    }
    // Saved. Now remove the files of photos that were removed or replaced – only after re-reading the record and
    // only files it doesn't use; if the record can't be read, nothing is removed and the files are listed instead.
    const kept = new Set(images.map((i) => i.path));
    const old = (hotel?.images ?? []).map((i) => i.path).filter((p) => !kept.has(p));
    const out = await removeUnusedHotelFiles(id, old);
    toast.success(fill(t.htSaved, { name: name.trim() }));
    if (out.remaining.length) {
      leftovers.add({ hotelId: id, hotelName: name.trim(), paths: out.remaining });
      toast.warning(fill(t.htSaveFilesLeft, { name: name.trim(), n: out.remaining.length }));
    }
    setSaving(false);
    finish(true);
  }

  const fresh = newPhotoCount(d);
  const who = name.trim() || hotel?.name || t.htThisHotel;
  const leaveBody = fresh ? fill(t.unsavedLeaveHotelPhotos, { name: who, n: fresh }) : fill(t.unsavedLeaveHotel, { name: who });
  const fieldCls = (bad: boolean) => `field ${bad ? "border-destructive ring-1 ring-destructive" : ""}`;
  return (
    <form onSubmit={(e) => void save(e)} noValidate className="space-y-5 pb-28" aria-labelledby="ht-form-title">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="ghost" size="sm" onClick={leave} disabled={saving}><ArrowLeft className="rtl:-scale-x-100" /> {t.htBack}</Button>
      </div>
      <h2 id="ht-form-title" className="kh-h2">{isNew ? t.htNewTitle : fill(t.htEditTitle, { name: hotel.name })}</h2>
      {restored && dirty && <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">{t.htDraftKept}</p>}
      {blocked && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span>{fill({ conflict: t.htSaveConflict, stale: t.htSaveStale, unknown: t.htSaveUnknown, exists: t.htSaveExists }[blocked], { name: hotel?.name ?? name.trim() })}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void latest()}><RefreshCw /> {t.htLoadLatest}</Button>
        </div>
      )}
      <LeftoverFiles />

      <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-sm md:grid-cols-2">
        <FormField label={t.htName} required error={errors.name} htmlFor="ht-name" className="md:col-span-2">
          <input id="ht-name" ref={nameRef} dir="ltr" className={`${fieldCls(!!errors.name)} text-start`} maxLength={120} placeholder={t.htNamePh} value={name}
            aria-required="true" aria-invalid={!!errors.name} aria-describedby={errors.name ? "ht-name-err" : undefined} onChange={(e) => { set({ name: e.target.value }); setErrors((x) => ({ ...x, name: undefined })); }} />
        </FormField>
        <FormField label={t.htCity} required error={errors.city} hint={t.htCityHint} htmlFor="ht-city">
          <select id="ht-city" className={fieldCls(!!errors.city)} value={city} aria-required="true" aria-invalid={!!errors.city} aria-describedby={errors.city ? "ht-city-err" : "ht-city-hint"} onChange={(e) => { set({ city: e.target.value as HotelCity | "" }); setErrors((x) => ({ ...x, city: undefined, name: undefined })); }}>
            <option value="" disabled>{t.htCityChoose}</option>
            <option value="makkah">{t.htMakkah}</option>
            <option value="madina">{t.htMadina}</option>
          </select>
        </FormField>
        <FormField label={t.htCategory} hint={t.htCategoryHint} htmlFor="ht-category">
          <select id="ht-category" dir="ltr" className="field text-start" value={category} aria-describedby="ht-category-hint" onChange={(e) => set({ category: e.target.value as HotelCategory })}>
            {HOTEL_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        </FormField>
        <FormField label={t.htDistance} error={errors.distance} hint={t.htDistanceHint} htmlFor="ht-distance">
          <input id="ht-distance" dir="ltr" inputMode="numeric" autoComplete="off" className={`${fieldCls(!!errors.distance)} text-start`} value={distance} placeholder="—"
            aria-invalid={!!errors.distance} aria-describedby={errors.distance ? "ht-distance-err" : "ht-distance-hint"} onChange={(e) => { set({ distance: e.target.value }); setErrors((x) => ({ ...x, distance: undefined })); }} />
        </FormField>
        <FormField label={t.htShuttle} hint={t.htShuttleHint} htmlFor="ht-shuttle">
          <select id="ht-shuttle" className="field" value={shuttle ? "yes" : "no"} aria-describedby="ht-shuttle-hint" onChange={(e) => set({ shuttle: e.target.value === "yes" })}>
            <option value="no">{t.htNo}</option>
            <option value="yes">{t.htYes}</option>
          </select>
        </FormField>
      </section>

      <section aria-labelledby="ht-photos-title" className="space-y-3 rounded-lg border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 id="ht-photos-title" className="font-display text-lg">{t.htPhotos}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{fill(t.htPhotosHint, { n: MAX_HOTEL_IMAGES })}</p>
          </div>
          <label className={`inline-flex h-11 items-center gap-2 rounded-md bg-accent px-5 text-sm font-bold text-accent-foreground shadow-sm focus-within:ring-2 focus-within:ring-secondary ${preparing || photos.length >= MAX_HOTEL_IMAGES ? "cursor-not-allowed opacity-70" : "cursor-pointer hover:bg-accent/90"}`}>
            <ImagePlus className="h-4 w-4" aria-hidden="true" /> {preparing ? fill(t.uploading, preparing) : t.htAddPhotos}
            <input type="file" accept={HOTEL_IMAGE_TYPES.join(",")} multiple className="sr-only" disabled={!!preparing || saving || photos.length >= MAX_HOTEL_IMAGES}
              onChange={(e) => { void pick(e.target.files, null); e.target.value = ""; }} />
          </label>
          <input ref={replaceInput} type="file" accept={HOTEL_IMAGE_TYPES.join(",")} className="hidden" tabIndex={-1} aria-hidden="true"
            onChange={(e) => { void pick(e.target.files, replacing.current); replacing.current = null; e.target.value = ""; }} />
        </div>
        {photoErrors.length > 0 && (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
            <p className="font-semibold text-destructive">{t.galNotUploaded}</p>
            <ul className="mt-1 list-disc ps-5">{photoErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setPhotoErrors([])}><X /> {t.close}</Button>
          </div>
        )}
        {!photos.length && <p className="rounded-md bg-muted p-4 text-sm text-muted-foreground">{t.htNoPhotos}</p>}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {photos.map((p, i) => {
            const isCover = p.key === coverKey;
            const src = p.kind === "stored" ? p.img.url : previews[p.key];
            return (
              <li key={p.key} className={`overflow-hidden rounded-lg border bg-background ${isCover ? "border-2 border-accent" : "border-border"}`}>
                <div className="relative aspect-[4/3] bg-muted">
                  {src && <img src={src} alt={fill(t.htPhotoN, { n: i + 1, name: name.trim() || "—" })} className="h-full w-full object-cover" />}
                  {isCover && <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-sm bg-accent px-2 py-0.5 text-xs font-bold text-accent-foreground"><Star className="h-3 w-3" aria-hidden="true" /> {t.htCover}</span>}
                  {p.kind === "new" && <span className="absolute end-2 top-2 rounded-sm bg-primary/85 px-2 py-0.5 text-xs font-semibold text-primary-foreground">{t.htNewPhoto}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-1 p-2">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 px-2 text-sm font-semibold">
                    <input type="radio" name="ht-cover" checked={isCover} onChange={() => set({ coverKey: p.key })} className="h-4 w-4 accent-[var(--accent)]" />
                    {isCover ? t.htCover : t.htMakeCover}
                  </label>
                  <span className="ms-auto flex gap-1">
                    <Button type="button" variant="ghost" size="sm" disabled={!!preparing || saving} onClick={() => { replacing.current = p.key; replaceInput.current?.click(); }} aria-label={`${t.htReplace} ${i + 1}`}><Replace /> {t.htReplace}</Button>
                    <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={saving} onClick={() => removePhoto(p.key)} aria-label={`${t.htRemovePhoto} ${i + 1}`}><Trash2 /> {t.htRemovePhoto}</Button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="kh-stickybar sticky bottom-20 z-10 rounded-lg border border-border bg-card/95 p-3 shadow-lg backdrop-blur md:bottom-4">
        {askLeave ? (
          <div role="alertdialog" aria-labelledby="ht-leave-title" aria-describedby="ht-leave-body" className="flex flex-wrap items-center gap-2"
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); stay(); } }}>
            <p className="me-auto min-w-0 text-sm"><b id="ht-leave-title" className="block text-base">{t.unsavedLeaveTitle}</b><span id="ht-leave-body">{leaveBody}</span></p>
            <Button ref={keepEditingRef} type="button" variant="navy" onClick={stay}>{t.unsavedKeepEditing}</Button>
            <Button type="button" variant="destructive" onClick={() => finish(false)}>{t.unsavedLeave}</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="navy" disabled={saving || !!preparing || !!blocked}><Save /> {saving ? t.htSaving : t.htSave}</Button>
            <Button type="button" variant="outline" disabled={saving} onClick={leave}>{t.htCancel}</Button>
            {dirty && <span className="text-sm text-muted-foreground">{t.unsaved}</span>}
          </div>
        )}
      </div>
    </form>
  );
}

function FormField({ label, required, error, hint, htmlFor, className = "", children }: { label: string; required?: boolean; error?: string | undefined; hint?: string; htmlFor: string; className?: string; children: ReactNode }) {
  return (
    <div className={`grid content-start gap-1.5 ${className}`}>
      <label htmlFor={htmlFor} className="text-sm font-semibold">{label}{required && <span className="ms-1 text-destructive" aria-hidden="true">*</span>}</label>
      {children}
      {error ? <p id={`${htmlFor}-err`} className="text-sm font-semibold text-destructive">{error}</p> : hint ? <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
