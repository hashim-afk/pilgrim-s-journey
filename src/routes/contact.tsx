import { PageHeader, SocialLinks } from "@/components/site-shell";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Loader2, Mail, MapPin, MessageCircle, Phone, RotateCcw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  classifySave,
  enquiryRow,
  enquirySignature,
  nameIsValid,
  newEnquiryId,
  phoneIsValid,
  rememberedEnquiryId,
  rememberEnquiryId,
  type EnquiryRow,
  type SaveOutcome,
} from "@/lib/enquiry-submit";
import { getCheckAnswer, stillUsable, type TimedAnswer } from "@/lib/enquiry-check";
import { CopyButton } from "@/components/copy-button";
import { PaymentDetails } from "@/components/payment-details";
import { trackEvent } from "@/lib/analytics";
import { business, whatsappLink } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { getSupabase } from "@/lib/supabase";
import { pageHead } from "@/lib/seo";
import { dicts, LANG_SWITCH_EVENT, Ltr, useI18n } from "@/i18n/context";
import { en } from "@/i18n/en";
import { ur } from "@/i18n/ur";

export const Route = createFileRoute("/contact")({
  head: ({ match }) => pageHead({ path: "/contact", lang: match.context.lang, ...dicts[match.context.lang].seo.contact }),
  component: Contact,
});

const TYPED_KEY = "kh-enquiry-typed";

type Attempt = { id: string; signature: string; row: EnquiryRow; waUrl: string; waOpened: boolean };

/**
 * Opens WhatsApp in a new window and says whether a window actually opened. window.open with "noopener" always
 * returns null, even when it worked, so a blocked pop-up couldn't be told apart. Instead an empty window is opened
 * first (same origin, so its link back to this page can be cut), then sent to WhatsApp.
 */
function openWhatsApp(url: string): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  try {
    win.opener = null;
  } catch {
    // Some browsers don't allow it; the window still opens.
  }
  win.location.href = url;
  return true;
}

function Contact() {
  const { t, l, lang } = useI18n();
  const { packages } = useContent();
  const c = t.contact;

  // The last enquiry sent from this page: its stable id (reused for retries and for pressing send again with the
  // same details, so it can never be saved twice), the WhatsApp link, and whether the WhatsApp window opened.
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [outcome, setOutcome] = useState<SaveOutcome | "saving" | null>(null);
  // Set synchronously, so a second press arriving before React re-renders is ignored too.
  const saving = useRef(false);
  // The page is first shown as server-rendered HTML. Until React has taken it over, pressing send would make the
  // browser submit the form itself, as a GET request that puts the name, phone and message in the page address
  // (history, server logs) and saves nothing. So send stays disabled until this component is running in the browser
  // (a disabled default button also stops Enter from submitting), and a notice offers WhatsApp and phone meanwhile.
  // Also covers JavaScript being off or the app's code failing to load. (Found 2026-10-22.)
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  // Changing language loads the page again, so what was typed is carried over: put in this tab's storage as the
  // language link is pressed, and taken out again as soon as the page is back.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    try {
      const typed = JSON.parse(sessionStorage.getItem(TYPED_KEY) ?? "{}") as Record<string, string>;
      sessionStorage.removeItem(TYPED_KEY);
      for (const [name, value] of Object.entries(typed)) {
        const field = formRef.current?.elements.namedItem(name);
        if (field && "value" in field) field.value = value;
      }
    } catch { /* storage unavailable: the form starts empty */ }
    const keep = () => {
      if (!formRef.current) return;
      try { sessionStorage.setItem(TYPED_KEY, JSON.stringify(Object.fromEntries(new FormData(formRef.current)))); } catch { /* storage unavailable */ }
    };
    window.addEventListener(LANG_SWITCH_EVENT, keep);
    return () => window.removeEventListener(LANG_SWITCH_EVENT, keep);
  }, []);

  // The "I'm not a robot" box. Ticking it works out the check, so the answer is ready before send is pressed
  // (WhatsApp must open inside that press). Each answer works once: a retry or another enquiry gets a new one in save().
  const [check, setCheck] = useState<"off" | "working" | "done" | "error">("off");
  const answer = useRef<TimedAnswer | null>(null);
  async function tick(event: ChangeEvent<HTMLInputElement>) {
    event.currentTarget.setCustomValidity("");
    if (!event.currentTarget.checked) return setCheck("off");
    if (stillUsable(answer.current)) return setCheck("done");
    setCheck("working");
    try {
      answer.current = await getCheckAnswer(getSupabase());
      setCheck("done");
    } catch (e) {
      console.error("Could not complete the check", e);
      setCheck("error");
    }
  }

  async function save(a: Attempt) {
    if (saving.current) return;
    saving.current = true;
    setOutcome("saving");
    let result: SaveOutcome;
    try {
      // Visitors can only add an enquiry, through this function and with a completed check; they can't read any back.
      const sb = getSupabase();
      const ready = stillUsable(answer.current) ? answer.current : await getCheckAnswer(sb);
      answer.current = null;
      const { error, status } = await sb.rpc("submit_enquiry", { p_check: ready.answer, p_enquiry: a.row });
      result = classifySave({ error, status });
      if (error) console.error("Could not save enquiry", result, error.message);
    } catch (e) {
      result = "uncertain";
      console.error("Could not save enquiry", result, e);
    }
    saving.current = false;
    setOutcome(result);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    // Spaces alone must not count as a name or phone number: check the trimmed values before anything is sent.
    const nameField = form.elements.namedItem("name") as HTMLInputElement;
    const phoneField = form.elements.namedItem("phone") as HTMLInputElement;
    nameField.setCustomValidity(nameIsValid(nameField.value) ? "" : c.nameRequired);
    phoneField.setCustomValidity(phoneIsValid(phoneField.value) ? "" : c.phoneRequired);
    const box = form.elements.namedItem("not-a-robot") as HTMLInputElement;
    box.setCustomValidity(box.checked ? "" : c.robotRequired);
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const { id: _unused, ...details } = enquiryRow("", data, lang);
    const signature = enquirySignature(details);
    // Same details as before (on this page, or in this tab before a reload): same id, so it can't be saved twice.
    const id =
      attempt && attempt.signature === signature ? attempt.id : (rememberedEnquiryId(signature) ?? newEnquiryId());
    rememberEnquiryId(id, signature);
    const row = { ...details, id };
    const message = ["Assalam-o-Alaikum, I would like to enquire about Umrah travel.", "", `Name: ${row.name}`, `Phone/WhatsApp: ${row.phone}`, `Package: ${data.get("package")}`, `Travellers: ${data.get("travellers")}`, `Preferred month: ${data.get("month")}`, `Message: ${data.get("message") || "—"}`].join("\n");
    const waUrl = whatsappLink(message);
    // Open WhatsApp now, inside the click (browsers block pop-ups opened later), then save a copy for the admin panel.
    const next: Attempt = { id, signature, row, waUrl, waOpened: openWhatsApp(waUrl) };
    setAttempt(next);
    trackEvent("generate_lead"); // the fact that an enquiry was sent, never its details
    void save(next);
  }

  const contacts = [
    { icon: MessageCircle, label: c.whatsapp, value: business.whatsapp[0] ?? "", href: business.whatsappUrl, ltr: true },
    { icon: MessageCircle, label: c.whatsappAlt, value: business.whatsapp[1] ?? "", href: business.whatsappAltUrl, ltr: true },
    { icon: Phone, label: c.phone, value: business.phone, href: `tel:${business.phone.replaceAll("-", "")}`, ltr: true },
    { icon: Mail, label: c.email, value: business.email, href: `mailto:${business.email}`, ltr: true },
    { icon: MapPin, label: c.office, value: l(business.office), href: business.directions, ltr: false },
  ];
  const label = "block text-sm font-medium";
  return <>
    <PageHeader title={c.title} intro={c.intro} />
    <section className="section-space"><div className="page-container grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
      <div className="card-surface h-fit p-6 md:p-8"><h2 className="font-display text-2xl">{c.reachTitle}</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">{c.reachText}</p>
        <div className="mt-6 divide-y divide-border">{contacts.map(({ icon: Icon, label: lab, value, href, ltr }) => <div key={lab} className="flex min-w-0 items-start gap-3 py-4"><Icon className="mt-1 h-[18px] w-[18px] shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><p className="text-[13px] text-muted-foreground">{lab}</p><a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel={href.startsWith("http") ? "noreferrer" : undefined} className="mt-1 block break-words font-medium leading-6 underline-offset-4 hover:underline">{ltr ? <Ltr>{value}</Ltr> : value}</a></div><CopyButton value={value} label={lab} /></div>)}</div>
        <Button asChild variant="outline" className="mt-5"><a href={business.directions} target="_blank" rel="noreferrer"><MapPin /> {c.directions}</a></Button>
        <h3 className="mt-7 text-sm font-medium">{t.common.followUs}</h3><SocialLinks className="mt-3" />
      </div>
      <div className="card-surface p-6 md:p-8"><h2 className="font-display text-2xl">{c.formTitle}</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">{c.formText}</p>
        <form ref={formRef} onSubmit={submit} className="mt-7 grid gap-5 sm:grid-cols-2">
          <label className={label}>{c.name} <span className="text-destructive">*</span><input className="field mt-2 min-h-12" name="name" required autoComplete="name" onInput={(e) => e.currentTarget.setCustomValidity("")} /></label>
          <label className={label}>{c.phoneField} <span className="text-destructive">*</span><input className="field mt-2 min-h-12 text-start" dir="ltr" name="phone" type="tel" required autoComplete="tel" placeholder="03XX-XXXXXXX" onInput={(e) => e.currentTarget.setCustomValidity("")} /></label>
          <label className={label}>{c.package} <span className="text-destructive">*</span><select className="field mt-2 min-h-12" name="package" required defaultValue=""><option value="" disabled>{c.selectPackage}</option>{packages.map((p) => <option key={p.id} value={p.name.en}>{l(p.name)}</option>)}<option value="Hajj guidance">{c.hajj}</option><option value="Not sure yet">{c.notSure}</option></select></label>
          <label className={label}>{c.travellers} <span className="text-destructive">*</span><input className="field mt-2 min-h-12" name="travellers" type="number" inputMode="numeric" min="1" max="100" required defaultValue="1" /></label>
          <label className={`${label} sm:col-span-2`}>{c.month} <span className="text-destructive">*</span><input className="field mt-2 min-h-12" name="month" type="month" required /></label>
          <label className={`${label} sm:col-span-2`}>{c.message} <span className="font-normal text-muted-foreground">{c.optional}</span><textarea className="field mt-2 min-h-32 resize-y" name="message" placeholder={c.messagePlaceholder} /></label>
          <p className="text-sm leading-6 text-muted-foreground sm:col-span-2">{t.privacy.formNote} <Link to="/privacy" className="font-medium text-primary underline underline-offset-4">{t.privacy.formLink}</Link></p>
          <div className="sm:col-span-2">
            {/* It has an id and no name, so it is not part of what the form sends or keeps when the language changes. */}
            <label className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg border border-border px-4 text-sm font-medium sm:w-80">
              {check === "working" && <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />}
              <input id="not-a-robot" type="checkbox" checked={check === "working" || check === "done"} disabled={!ready || check === "working"} onChange={(e) => void tick(e)} className={check === "working" ? "sr-only" : "h-5 w-5 shrink-0 accent-primary"} />
              {c.robot}
            </label>
            <p role="status" data-check={check} className={check === "error" ? "mt-2 text-sm leading-6 text-destructive" : "sr-only"}>{check === "working" ? c.robotWorking : check === "done" ? c.robotDone : check === "error" ? c.robotError : ""}</p>
          </div>
          <div className="sm:col-span-2"><Button type="submit" variant="navy" size="lg" className="w-full sm:w-auto" disabled={!ready || check === "working" || outcome === "saving"} aria-disabled={!ready || check === "working" || outcome === "saving"} aria-describedby={ready ? undefined : "enquiry-not-ready"}><Send className="rtl:-scale-x-100" /> {c.submit}</Button>
            {!ready && <div id="enquiry-not-ready" data-testid="enquiry-not-ready" className="mt-3 space-y-3 text-sm leading-6 text-muted-foreground">{/* Shown before the app is running, when the page is still the server's HTML: in both languages. */}<p lang="en" dir="ltr">{en.contact.formNotReady}</p><p lang="ur" dir="rtl">{ur.contact.formNotReady}</p><div className="flex flex-wrap gap-3"><Button asChild variant="outline"><a href={business.whatsappUrl} target="_blank" rel="noopener noreferrer"><MessageCircle /> {c.whatsapp}</a></Button><Button asChild variant="outline"><a href={`tel:${business.phone.replaceAll("-", "")}`}><Phone /> {c.call.split("{phone}")[0]}<Ltr>{business.phone}</Ltr>{c.call.split("{phone}")[1]}</a></Button></div></div>}
          </div>
        </form>
        {/* Always present, so screen readers announce what changes in it. Stays until the next send: never a passing toast. */}
        <div className="mt-6 space-y-3" aria-live="polite" data-testid="enquiry-status">
          {attempt && outcome ? <>
            {outcome === "failed" || outcome === "uncertain"
              ? <p role="alert" data-outcome={outcome} className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm font-semibold leading-6">{c[outcome]}</p>
              : <p data-outcome={outcome} className={`rounded-lg border p-4 text-sm leading-6 ${outcome === "saved" ? "border-success/40 bg-success/5 font-semibold" : "border-border bg-muted/40"}`}>{c[outcome]}</p>}
            <p data-whatsapp={attempt.waOpened ? "opened" : "blocked"} className={`text-sm leading-6 ${attempt.waOpened ? "text-muted-foreground" : "font-semibold"}`}>{attempt.waOpened ? c.waOpened : c.waBlocked}</p>
            {(outcome === "failed" || outcome === "uncertain" || !attempt.waOpened) && <div className="flex flex-wrap gap-3">
              {(outcome === "failed" || outcome === "uncertain") && <Button type="button" variant="navy" onClick={() => void save(attempt)}><RotateCcw className="rtl:-scale-x-100" /> {c.retry}</Button>}
              <Button asChild variant="navy"><a href={attempt.waUrl} target="_blank" rel="noopener noreferrer"><MessageCircle /> {c.openWhatsapp}</a></Button>
              <Button asChild variant="outline"><a href={`tel:${business.phone.replaceAll("-", "")}`}><Phone /> {c.call.split("{phone}")[0]}<Ltr>{business.phone}</Ltr>{c.call.split("{phone}")[1]}</a></Button>
            </div>}
          </> : null}
        </div>
      </div>
    </div></section>
    <section id="how-to-pay" className="scroll-mt-24 pb-20"><div className="page-container max-w-3xl"><PaymentDetails /></div></section>
  </>;
}
