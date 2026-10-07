import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { useAdminI18n } from "@/lib/admin-i18n";
import type { Accounts } from "@/components/admin-accounts";

/** Demo records carry this note (invoices, agencies, hotels, tickets, quotes) or admin note (enquiries). */
export const DEMO_MARK = "DEMO DATA";
export const hasDemoData = (data: Accounts | null) =>
  !!data && (data.invoices.some((i) => i.notes.startsWith(DEMO_MARK)) || data.agencies.some((a) => a.notes.startsWith(DEMO_MARK)));

/** Banner shown while demo data is loaded, with a button that removes only the demo records. */
export function DemoBanner({ data, reload }: { data: Accounts | null; reload: () => Promise<void> }) {
  const { t } = useAdminI18n();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!hasDemoData(data)) return null;

  async function remove() {
    setBusy(true);
    const sb = getSupabase();
    const like = `${DEMO_MARK}%`;
    const { data: ags } = await sb.from("agencies").select("id").like("notes", like);
    const agencyIds = (ags ?? []).map((a: { id: string }) => a.id);
    const steps = [
      agencyIds.length ? sb.from("agency_payments").delete().in("agency_id", agencyIds) : null,
      sb.from("package_quotes").delete().like("notes", like),
      sb.from("tickets").delete().like("notes", like),
      agencyIds.length ? sb.from("agency_bills").delete().in("agency_id", agencyIds) : null,
      sb.from("invoices").delete().like("notes", like),
      sb.from("agencies").delete().like("notes", like),
      sb.from("hotels").delete().like("notes", like),
      sb.from("enquiries").delete().like("admin_note", like),
    ];
    for (const step of steps) {
      if (!step) continue;
      const { error } = await step;
      if (error) { setBusy(false); toast.error(error.message); await reload(); return; }
    }
    setBusy(false);
    toast.success(t.demoRemoved);
    window.location.reload();
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed border-accent bg-accent/10 px-5 py-3 text-sm">
      <span className="flex items-center gap-2"><FlaskConical className="h-5 w-5 shrink-0 text-[#8a5a12]" aria-hidden="true" /><span><b>{t.demoTitle}</b> {t.demoHelp}</span></span>
      {armed
        ? <span className="flex gap-2"><Button variant="destructive" size="sm" disabled={busy} onClick={() => void remove()}>{busy ? t.demoRemoving : t.demoConfirm}</Button><Button variant="ghost" size="sm" onClick={() => setArmed(false)}>{t.close}</Button></span>
        : <Button variant="outline" size="sm" onClick={() => setArmed(true)}>{t.demoRemove}</Button>}
    </div>
  );
}
