import { MessageCircle, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/copy-button";
import { business, whatsappLink } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { fmt, Ltr, useI18n } from "@/i18n/context";

const fields = ["bankName", "accountTitle", "accountNumber", "iban", "jazzCash", "easypaisa"] as const;

export function PaymentDetails() {
  const { t, l } = useI18n();
  const { payment } = useContent();
  const filled = fields.filter((key) => String(payment[key] ?? "").trim());
  const instalment = l(payment.instalmentNote ?? { en: "", ur: "" }).trim();

  return (
    <div className="card-surface p-6 md:p-8">
      <p className="text-sm text-muted-foreground">{t.payment.eyebrow}</p>
      <h2 className="mt-2 font-display text-3xl">{t.payment.title}</h2>
      {filled.length ? (
        <dl className="mt-6 divide-y divide-border">
          {filled.map((key) => (
            <div key={key} className="flex min-w-0 items-center gap-3 py-3">
              <div className="min-w-0 flex-1"><dt className="text-xs font-bold text-muted-foreground">{t.payment[key]}</dt><dd className="mt-1 break-all font-semibold"><Ltr>{payment[key]}</Ltr></dd></div>
              <CopyButton value={payment[key]} label={t.payment[key]} />
            </div>
          ))}
        </dl>
      ) : (
        <div className="mt-5">
          <p className="leading-7">{t.payment.askTitle}</p>
          <Button asChild variant="whatsapp" className="mt-4"><a href={whatsappLink("Assalam-o-Alaikum, please share your verified payment details.")} target="_blank" rel="noreferrer"><MessageCircle /> {t.payment.askButton}</a></Button>
        </div>
      )}
      {instalment && <p className="mt-5 text-sm leading-7"><strong>{t.payment.instalments}:</strong> {instalment}</p>}
      <p className="mt-6 flex gap-3 rounded-md border border-accent/50 bg-accent/10 p-4 text-sm leading-6"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><span>{fmt(t.payment.safety, { phone: "\u2066" + business.phone + "\u2069" })}</span></p>
    </div>
  );
}
