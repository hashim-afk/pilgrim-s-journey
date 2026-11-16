import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/admin-kit";
import { getSupabase } from "@/lib/supabase";
import { fill, useAdminI18n } from "@/lib/admin-i18n";
import { ImageReadError, prepareImage } from "@/lib/image-resize";

export const PROOFS_BUCKET = "proofs";
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_INPUT_BYTES = 30 * 1024 * 1024;

export type Attachment = {
  id: string; invoice_id: string | null; invoice_payment_id: string | null; agency_payment_id: string | null;
  path: string; file_name: string; content_type: string; size_bytes: number; created_at: string;
};
export type AttachmentOwner = { invoice_id: string } | { invoice_payment_id: string } | { agency_payment_id: string };

function ownerKey(o: AttachmentOwner): [keyof Attachment, string, string] {
  if ("invoice_id" in o) return ["invoice_id", o.invoice_id, "invoice"];
  if ("invoice_payment_id" in o) return ["invoice_payment_id", o.invoice_payment_id, "payment"];
  return ["agency_payment_id", o.agency_payment_id, "agency"];
}
export function attachmentsFor(all: Attachment[], o: AttachmentOwner) {
  const [k, id] = ownerKey(o);
  return all.filter((a) => a[k] === id);
}

/** Delete the stored files for these attachments (call before deleting the payment/invoice they belong to). */
export async function removeStoredFiles(items: Attachment[]) {
  if (!items.length) return;
  await getSupabase().storage.from(PROOFS_BUCKET).remove(items.map((a) => a.path));
}

async function openAttachment(a: Attachment, failMsg: string) {
  // Open the tab first (inside the tap) so phones don't block it, then point it at a short-lived link.
  const w = window.open("", "_blank");
  const { data, error } = await getSupabase().storage.from(PROOFS_BUCKET).createSignedUrl(a.path, 300);
  if (error || !data?.signedUrl) { w?.close(); toast.error(failMsg); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

export function ProofBadge({ count }: { count: number }) {
  const { t } = useAdminI18n();
  return count
    ? <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success"><Paperclip className="h-3 w-3" />{count}</span>
    : <span className="rounded-full border border-accent/50 bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{t.acNoProof}</span>;
}

export function Attachments({ owner, all, reload, compact = false }: { owner: AttachmentOwner; all: Attachment[]; reload: () => Promise<void>; compact?: boolean }) {
  const { t } = useAdminI18n();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string>("");
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const items = attachmentsFor(all, owner);
  const [col, ownerId, folder] = ownerKey(owner);
  const imageKey = items.filter((a) => a.content_type.startsWith("image/")).map((a) => a.path).join("|");

  useEffect(() => {
    const paths = imageKey ? imageKey.split("|") : [];
    if (!paths.length) { setThumbs({}); return; }
    let live = true;
    void getSupabase().storage.from(PROOFS_BUCKET).createSignedUrls(paths, 600).then(({ data }) => {
      if (!live || !data) return;
      setThumbs(Object.fromEntries(data.filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl as string])));
    });
    return () => { live = false; };
  }, [imageKey]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    let done = 0;
    for (const [i, file] of list.entries()) {
      setBusy(fill(t.uploading, { i: i + 1, n: list.length }));
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
      if (!isPdf && !isImage) { toast.error(fill(t.acProofBadType, { name: file.name })); continue; }
      if (file.size > MAX_INPUT_BYTES || (isPdf && file.size > MAX_BYTES)) { toast.error(fill(t.acProofTooBig, { name: file.name })); continue; }
      let blob: Blob = file, type = "application/pdf", name = file.name;
      if (isImage) {
        try {
          const p = await prepareImage(file);
          blob = p.blob; type = p.type; name = p.name;
          if (!["image/jpeg", "image/png", "image/webp"].includes(type)) { toast.error(fill(t.acProofBadType, { name: file.name })); continue; }
        } catch (e) {
          toast.error(e instanceof ImageReadError ? fill(t.acProofBadType, { name: file.name }) : String(e));
          continue;
        }
      }
      if (blob.size > MAX_BYTES) { toast.error(fill(t.acProofTooBig, { name: file.name })); continue; }
      const ext = type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
      const path = `${folder}/${ownerId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const sb = getSupabase();
      const up = await sb.storage.from(PROOFS_BUCKET).upload(path, blob, { contentType: type, upsert: false });
      if (up.error) { toast.error(fill(t.notSaved, { msg: up.error.message })); continue; }
      const ins = await sb.from("attachments").insert({ [col]: ownerId, path, file_name: name.slice(0, 200), content_type: type, size_bytes: blob.size });
      if (ins.error) { await sb.storage.from(PROOFS_BUCKET).remove([path]); toast.error(fill(t.notSaved, { msg: ins.error.message })); continue; }
      done++;
    }
    setBusy("");
    if (done) { toast.success(t.acProofAdded); await reload(); }
  }

  async function remove(a: Attachment) {
    const sb = getSupabase();
    const { error } = await sb.from("attachments").delete().eq("id", a.id);
    if (error) { toast.error(error.message); return false; } // the dialog stays open
    await sb.storage.from(PROOFS_BUCKET).remove([a.path]);
    await reload();
    return true;
  }

  return (
    <div className={compact ? "mt-2" : "mt-3"}>
      <div className="flex flex-wrap items-center gap-2">
        {items.map((a) => (
          <span key={a.id} className="group relative inline-flex items-center gap-2 rounded-md border border-border bg-background p-1 pe-2 text-xs">
            <button type="button" onClick={() => void openAttachment(a, t.acProofOpenFail)} className="flex items-center gap-2" title={a.file_name}>
              {a.content_type.startsWith("image/") && thumbs[a.path]
                ? <img src={thumbs[a.path]} alt="" className="h-10 w-10 rounded object-cover" />
                : <span className="flex h-10 w-10 items-center justify-center rounded bg-muted"><FileText className="h-5 w-5 text-secondary" /></span>}
              <span className="max-w-32 truncate">{a.file_name || "file"}</span>
            </button>
            <RemoveButton label={t.acProofDelete} name={a.file_name || "file"} onConfirm={() => remove(a)} />
          </span>
        ))}
        <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => input.current?.click()}>
          <Paperclip /> {busy || t.acAttach}
        </Button>
        {!items.length && !compact && <span className="text-xs text-muted-foreground">{t.acAttachHint}</span>}
        <input ref={input} type="file" accept="image/*,application/pdf,.pdf" multiple className="sr-only" tabIndex={-1} aria-hidden="true"
          onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
      </div>
    </div>
  );
}

function RemoveButton({ label, name, onConfirm }: { label: string; name: string; onConfirm: () => Promise<boolean | void> }) {
  // D2: the one confirmation dialog (it used to be "click again").
  const { t } = useAdminI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`${label}: ${name}`} title={label} aria-haspopup="dialog" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={fill(t.acProofRemoveTitle, { name })} body={t.acProofRemoveBody} confirmLabel={label} onConfirm={onConfirm} />
    </>
  );
}
