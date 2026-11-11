import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { useAdminI18n } from "@/lib/admin-i18n";
import type { Accounts } from "@/components/admin-accounts";
import { ConfirmDialog } from "@/components/admin-kit";

/** Demo records carry this note (invoices, agencies, hotels, tickets, quotes) or admin note (enquiries). */
export const DEMO_MARK = "DEMO DATA";
export const hasDemoData = (data: Accounts | null) =>
  !!data && (data.invoices.some((i) => i.notes.startsWith(DEMO_MARK)) || data.agencies.some((a) => a.notes.startsWith(DEMO_MARK)));

/** Banner shown while demo data is loaded, with a button that removes only the demo records. */
export function DemoBanner({ data, reload }: { data: Accounts | null; reload: () => Promise<void> }) {
  const { t } = useAdminI18n();
  const [ask, setAsk] = useState(false);
  if (!hasDemoData(data)) return null;

  async function remove(): Promise<void> {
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
      // The dialog stays open and shows why; the list is refreshed so it shows what is left.
      if (error) { await reload(); throw new Error(error.message); }
    }
    toast.success(t.demoRemoved);
    window.location.reload();
  }

  return (
    <div className="kh-warn flex-wrap items-center justify-between">
      <span className="flex min-w-0 flex-1 items-start gap-2.5"><FlaskConical className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span><b>{t.demoTitle}</b> {t.demoHelp}</span></span>
      <Button variant="outline" size="sm" onClick={() => setAsk(true)}>{t.demoRemove}</Button>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title={t.demoRemove} body={t.demoHelp} confirmLabel={t.demoConfirm} onConfirm={remove} />
    </div>
  );
}
