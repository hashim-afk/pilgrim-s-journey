import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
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

const cityName = (t: AdminDict, c: HotelCity) => (c === "makkah" ? t.htMakkah : t.htMadina);

/** Remove stored photo files. Returns an error message, or null when everything went. */
async function removeFiles(paths: string[]): Promise<string | null> {
  if (!paths.length) return null;
  const { error } = await getSupabase().storage.from(GALLERY_BUCKET).remove(paths);
  return error ? error.message : null;
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */
export function HotelsTab() {
  const { t } = useAdminI18n();
  const [hotels, setHotels] = useState<SiteHotel[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SiteHotel | "new" | null>(null);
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
    // Photos first, so a deleted hotel never leaves files behind.
    const fileError = await removeFiles(h.images.map((i) => i.path));
    if (fileError) { toast.error(fill(t.htSaveError, { msg: fileError })); setBusy(false); return; }
    const { error } = await getSupabase().from("site_hotels").delete().eq("id", h.id);
    if (error) {
      // Keep the record honest: its photos are gone.
      await getSupabase().from("site_hotels").update({ images: [], cover: null }).eq("id", h.id);
      toast.error(fill(t.htSaveError, { msg: error.message }));
    } else {
      toast.success(fill(t.htDeleted, { name: h.name }));
    }
    setBusy(false);
    setConfirming(null);
    await load();
  }

  if (editing) {
    return <HotelForm hotel={editing === "new" ? null : editing} all={hotels ?? []}
      onDone={async (saved) => { setEditing(null); if (saved) await load(); window.scrollTo({ top: 0 }); }} />;
  }

  return (
    <div className="space-y-5 pb-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="flex items-center gap-2 font-display text-2xl"><Hotel className="h-6 w-6 text-secondary" aria-hidden="true" /> {t.htTitle}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.htHelp}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><a href="/hotels" target="_blank" rel="noreferrer"><ExternalLink /> {t.htViewPage}</a></Button>
          <Button variant="gold" onClick={() => setEditing("new")}><Plus /> {t.htAdd}</Button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span>{fill(t.htLoadError, { msg: loadError })}</span>
          <Button variant="outline" size="sm" onClick={() => void load()}><RefreshCw /> {t.htRetry}</Button>
        </div>
      )}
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
                      <td className="px-4 py-3"><RowActions hotel={h} confirming={confirming === h.id} busy={busy} onEdit={() => setEditing(h)} onAsk={() => setConfirming(h.id)} onCancel={() => setConfirming(null)} onDelete={() => void remove(h)} /></td>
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
                    <RowActions hotel={h} confirming={confirming === h.id} busy={busy} onEdit={() => setEditing(h)} onAsk={() => setConfirming(h.id)} onCancel={() => setConfirming(null)} onDelete={() => void remove(h)} />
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

function RowActions({ hotel, confirming, busy, onEdit, onAsk, onCancel, onDelete }: { hotel: SiteHotel; confirming: boolean; busy: boolean; onEdit: () => void; onAsk: () => void; onCancel: () => void; onDelete: () => void }) {
  const { t } = useAdminI18n();
  if (confirming) {
    return (
      <div role="alertdialog" aria-label={t.htDeleteTitle} className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-start text-sm">
        <p className="font-semibold">{fill(t.htDeleteConfirm, { name: hotel.name })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="destructive" size="sm" disabled={busy} onClick={onDelete}><Trash2 /> {busy ? t.htSaving : t.htDeleteYes}</Button>
          <Button variant="outline" size="sm" disabled={busy} autoFocus onClick={onCancel}>{t.galKeep}</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <Button variant="outline" size="sm" onClick={onEdit} aria-label={`${t.htEdit}: ${hotel.name}`}><Pencil /> {t.htEdit}</Button>
      <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={onAsk} aria-label={`${t.htDelete}: ${hotel.name}`}><Trash2 /> {t.htDelete}</Button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit form                                                     */
/* ------------------------------------------------------------------ */
/** A photo in the form: already stored, or picked now and uploaded only when the hotel is saved. */
type FormPhoto =
  | { key: string; kind: "stored"; img: HotelImage }
  | { key: string; kind: "new"; blob: Blob; type: string; name: string; preview: string };

let keySeq = 0;
const nextKey = () => `p${++keySeq}`;

function HotelForm({ hotel, all, onDone }: { hotel: SiteHotel | null; all: SiteHotel[]; onDone: (saved: boolean) => void | Promise<void> }) {
  const { t } = useAdminI18n();
  const isNew = !hotel;
  const id = useRef(hotel?.id ?? crypto.randomUUID()).current;
  const [name, setName] = useState(hotel?.name ?? "");
  const [city, setCity] = useState<HotelCity | "">(hotel?.city ?? "");
  const [category, setCategory] = useState<HotelCategory>(hotel?.category ?? "none");
  const [distance, setDistance] = useState(hotel?.distance_m !== null && hotel?.distance_m !== undefined ? String(hotel.distance_m) : "");
  const [shuttle, setShuttle] = useState(hotel?.shuttle ?? false);
  const initialPhotos = useRef<FormPhoto[]>((hotel?.images ?? []).map((img) => ({ key: nextKey(), kind: "stored", img }))).current;
  const [photos, setPhotos] = useState<FormPhoto[]>(initialPhotos);
  const [coverKey, setCoverKey] = useState<string | null>(() => initialPhotos.find((p) => p.kind === "stored" && p.img.path === hotel?.cover)?.key ?? null);
  const [errors, setErrors] = useState<Partial<Record<"name" | "city" | "distance", string | undefined>>>({});
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);
  const [preparing, setPreparing] = useState<{ i: number; n: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const replaceInput = useRef<HTMLInputElement | null>(null);
  const replacing = useRef<string | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);

  // Free the local previews when leaving.
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => { for (const p of photosRef.current) if (p.kind === "new") URL.revokeObjectURL(p.preview); }, []);
  useEffect(() => { nameRef.current?.focus(); }, []);

  const dirty = name !== (hotel?.name ?? "") || city !== (hotel?.city ?? "") || category !== (hotel?.category ?? "none") ||
    distance !== (hotel?.distance_m != null ? String(hotel.distance_m) : "") || shuttle !== (hotel?.shuttle ?? false) || photos !== initialPhotos ||
    coverKey !== (initialPhotos.find((p) => p.kind === "stored" && p.img.path === hotel?.cover)?.key ?? null);

  function leave() {
    if (dirty && !window.confirm(t.htUnsaved)) return;
    void onDone(false);
  }

  /** Check, shrink and keep picked files; nothing is uploaded until Save. */
  async function pick(files: FileList | null, replaceKey: string | null) {
    if (!files?.length) return;
    const list = Array.from(replaceKey ? [files[0]!] : files);
    const room = MAX_HOTEL_IMAGES - photos.length + (replaceKey ? 1 : 0);
    const problems: string[] = [];
    const added: FormPhoto[] = [];
    for (const [i, file] of list.entries()) {
      if (added.length >= room) { problems.push(fill(t.htTooMany, { n: MAX_HOTEL_IMAGES })); break; }
      setPreparing({ i: i + 1, n: list.length });
      if (!HOTEL_IMAGE_TYPES.includes(file.type)) { problems.push(fill(t.galBadType, { name: file.name })); continue; }
      if (file.size > MAX_INPUT_BYTES) { problems.push(fill(t.tooBig, { name: file.name })); continue; }
      try {
        const img = await prepareImage(file);
        added.push({ key: nextKey(), kind: "new", blob: img.blob, type: img.type, name: img.name, preview: URL.createObjectURL(img.blob) });
      } catch (err) {
        problems.push(err instanceof ImageReadError ? fill(t.notImage, { name: file.name }) : `${file.name}: ${String(err)}`);
      }
    }
    setPreparing(null);
    setPhotoErrors(problems);
    if (!added.length) return;
    if (replaceKey) {
      const fresh = added[0]!;
      setPhotos((ps) => ps.map((p) => { if (p.key !== replaceKey) return p; if (p.kind === "new") URL.revokeObjectURL(p.preview); return fresh; }));
      setCoverKey((c) => (c === replaceKey || c === null ? fresh.key : c));
    } else {
      setPhotos((ps) => [...ps, ...added]);
      setCoverKey((c) => c ?? added[0]!.key);
    }
  }

  function removePhoto(key: string) {
    setPhotos((ps) => {
      const gone = ps.find((p) => p.key === key);
      if (gone?.kind === "new") URL.revokeObjectURL(gone.preview);
      const next = ps.filter((p) => p.key !== key);
      setCoverKey((c) => (c === key ? next[0]?.key ?? null : c));
      return next;
    });
  }

  function validate() {
    const e: typeof errors = {};
    const n = name.trim();
    if (!n) e.name = t.htNeedName;
    if (!city) e.city = t.htNeedCity;
    const d = parseDistance(distance);
    if (!d.ok) e.distance = { number: t.htDistNumber, positive: t.htDistPositive, whole: t.htDistWhole, tooFar: t.htDistTooFar }[d.error];
    if (n && city && all.some((h) => h.id !== id && h.city === city && h.name.trim().toLowerCase() === n.toLowerCase())) e.name = fill(t.htDuplicate, { name: n, city: cityName(t, city) });
    setErrors(e);
    return { ok: Object.keys(e).length === 0, distance: d.ok ? d.value : null };
  }

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const v = validate();
    if (!v.ok || !city) { toast.error(t.htFixErrors); return; }
    setSaving(true);
    const supabase = getSupabase();
    const uploaded: string[] = [];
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
      let error;
      if (isNew) {
        const order = Math.max(0, ...all.filter((h) => h.city === city).map((h) => h.sort_order)) + 1;
        ({ error } = await supabase.from("site_hotels").insert({ id, ...row, sort_order: order }));
      } else {
        // Moving to the other city puts it at the end of that list.
        const extra = hotel && hotel.city !== city ? { sort_order: Math.max(0, ...all.filter((h) => h.city === city).map((h) => h.sort_order)) + 1 } : {};
        ({ error } = await supabase.from("site_hotels").update({ ...row, ...extra }).eq("id", id));
      }
      if (error) throw new Error(error.code === "23505" ? fill(t.htDuplicate, { name: row.name, city: cityName(t, city) }) : error.message);
    } catch (err) {
      await removeFiles(uploaded); // nothing half-saved is left in storage
      setSaving(false);
      toast.error(fill(t.htSaveError, { msg: err instanceof Error ? err.message : String(err) }));
      return;
    }
    // Saved. Now delete the files of photos that were removed or replaced.
    const kept = new Set(images.map((i) => i.path));
    const cleanup = await removeFiles((hotel?.images ?? []).map((i) => i.path).filter((p) => !kept.has(p)));
    if (cleanup) toast.warning(fill(t.htPhotoCleanup, { msg: cleanup }));
    toast.success(fill(t.htSaved, { name: name.trim() }));
    setSaving(false);
    await onDone(true);
  }

  const fieldCls = (bad: boolean) => `field ${bad ? "border-destructive ring-1 ring-destructive" : ""}`;
  return (
    <form onSubmit={(e) => void save(e)} noValidate className="space-y-5 pb-28" aria-labelledby="ht-form-title">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="ghost" size="sm" onClick={leave}><ArrowLeft className="rtl:-scale-x-100" /> {t.htBack}</Button>
      </div>
      <h1 id="ht-form-title" className="font-display text-2xl">{isNew ? t.htNewTitle : fill(t.htEditTitle, { name: hotel.name })}</h1>

      <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-sm md:grid-cols-2">
        <FormField label={t.htName} required error={errors.name} htmlFor="ht-name" className="md:col-span-2">
          <input id="ht-name" ref={nameRef} dir="ltr" className={`${fieldCls(!!errors.name)} text-start`} maxLength={120} placeholder={t.htNamePh} value={name}
            aria-required="true" aria-invalid={!!errors.name} aria-describedby={errors.name ? "ht-name-err" : undefined} onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: undefined })); }} />
        </FormField>
        <FormField label={t.htCity} required error={errors.city} hint={t.htCityHint} htmlFor="ht-city">
          <select id="ht-city" className={fieldCls(!!errors.city)} value={city} aria-required="true" aria-invalid={!!errors.city} aria-describedby={errors.city ? "ht-city-err" : "ht-city-hint"} onChange={(e) => { setCity(e.target.value as HotelCity | ""); setErrors((x) => ({ ...x, city: undefined, name: undefined })); }}>
            <option value="" disabled>{t.htCityChoose}</option>
            <option value="makkah">{t.htMakkah}</option>
            <option value="madina">{t.htMadina}</option>
          </select>
        </FormField>
        <FormField label={t.htCategory} hint={t.htCategoryHint} htmlFor="ht-category">
          <select id="ht-category" dir="ltr" className="field text-start" value={category} aria-describedby="ht-category-hint" onChange={(e) => setCategory(e.target.value as HotelCategory)}>
            {HOTEL_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        </FormField>
        <FormField label={t.htDistance} error={errors.distance} hint={t.htDistanceHint} htmlFor="ht-distance">
          <input id="ht-distance" dir="ltr" inputMode="numeric" autoComplete="off" className={`${fieldCls(!!errors.distance)} text-start`} value={distance} placeholder="—"
            aria-invalid={!!errors.distance} aria-describedby={errors.distance ? "ht-distance-err" : "ht-distance-hint"} onChange={(e) => { setDistance(e.target.value); setErrors((x) => ({ ...x, distance: undefined })); }} />
        </FormField>
        <FormField label={t.htShuttle} hint={t.htShuttleHint} htmlFor="ht-shuttle">
          <select id="ht-shuttle" className="field" value={shuttle ? "yes" : "no"} aria-describedby="ht-shuttle-hint" onChange={(e) => setShuttle(e.target.value === "yes")}>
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
            const src = p.kind === "stored" ? p.img.url : p.preview;
            return (
              <li key={p.key} className={`overflow-hidden rounded-lg border bg-background ${isCover ? "border-2 border-accent" : "border-border"}`}>
                <div className="relative aspect-[4/3] bg-muted">
                  <img src={src} alt={fill(t.htPhotoN, { n: i + 1, name: name.trim() || "—" })} className="h-full w-full object-cover" />
                  {isCover && <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-sm bg-accent px-2 py-0.5 text-xs font-bold text-accent-foreground"><Star className="h-3 w-3" aria-hidden="true" /> {t.htCover}</span>}
                  {p.kind === "new" && <span className="absolute end-2 top-2 rounded-sm bg-primary/85 px-2 py-0.5 text-xs font-semibold text-primary-foreground">{t.htNewPhoto}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-1 p-2">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 px-2 text-sm font-semibold">
                    <input type="radio" name="ht-cover" checked={isCover} onChange={() => setCoverKey(p.key)} className="h-4 w-4 accent-[var(--accent)]" />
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

      <div className="sticky bottom-20 z-10 flex flex-wrap gap-2 rounded-lg border border-border bg-card/95 p-3 shadow-lg backdrop-blur md:bottom-4">
        <Button type="submit" variant="navy" disabled={saving || !!preparing}><Save /> {saving ? t.htSaving : t.htSave}</Button>
        <Button type="button" variant="outline" disabled={saving} onClick={leave}>{t.htCancel}</Button>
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
