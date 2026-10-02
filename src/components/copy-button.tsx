import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fmt, useI18n } from "@/i18n/context";

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const { t } = useI18n();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(fmt(t.common.copied, { label }));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t.common.copyFail);
    }
  }
  const aria = fmt(t.common.copy, { label });
  return <Button type="button" variant="ghost" size="icon" onClick={copy} aria-label={aria} title={aria} className="shrink-0">{copied ? <Check /> : <Copy />}</Button>;
}
