import { createFileRoute } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { Mail, MapPin, MessageCircle, Phone, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/copy-button";
import { PaymentDetails } from "@/components/payment-details";
import { business, whatsappLink } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { getSupabase } from "@/lib/supabase";
import { pageHead } from "@/lib/seo";
import { Ltr, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/contact")({
  head: () => pageHead({
    path: "/contact",
    title: "Contact Our Rawalpindi Umrah Agency | Karwan-e-Hasnat",
    description: "Contact Karwan-e-Hasnat Travel & Tours on WhatsApp, by phone or at our 6th Road, Rawalpindi office. Send your Umrah enquiry today.",
    ogTitle: "Contact Karwan-e-Hasnat Travel & Tours",
    ogDescription: "Talk to our Rawalpindi team about Umrah packages, departures and Hajj guidance.",
  }),
  component: Contact,
});

function Contact() {
  const { t, l, lang } = useI18n();
  const { packages } = useContent();
  const c = t.contact;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const message = ["Assalam-o-Alaikum, I would like to enquire about Umrah travel.", "", `Name: ${data.get("name")}`, `Phone/WhatsApp: ${data.get("phone")}`, `Package: ${data.get("package")}`, `Travellers: ${data.get("travellers")}`, `Preferred month: ${data.get("month")}`, `Message: ${data.get("message") || "—"}`].join("\n");
    // Open WhatsApp straight away (must happen inside the click), then save a copy for the admin panel.
    window.open(whatsappLink(message), "_blank", "noopener,noreferrer");
    toast.success(c.success);
    const travellers = Number(data.get("travellers"));
    void getSupabase().from("enquiries").insert({
      name: String(data.get("name") ?? "").trim().slice(0, 120),
      phone: String(data.get("phone") ?? "").trim().slice(0, 40),
      package: String(data.get("package") ?? "").slice(0, 120) || null,
      travellers: Number.isFinite(travellers) && travellers > 0 ? travellers : null,
      preferred_month: String(data.get("month") ?? "").slice(0, 80) || null,
      message: String(data.get("message") ?? "").trim().slice(0, 2000) || null,
      language: lang,
    }).then(({ error }) => { if (error) console.error("Could not save enquiry", error.message); });
  }

  const contacts = [
    { icon: MessageCircle, label: c.whatsapp, value: business.whatsapp[0] ?? "", href: business.whatsappUrl, ltr: true },
    { icon: MessageCircle, label: c.whatsappAlt, value: business.whatsapp[1] ?? "", href: business.whatsappAltUrl, ltr: true },
    { icon: Phone, label: c.phone, value: business.phone, href: `tel:${business.phone.replaceAll("-", "")}`, ltr: true },
    { icon: Mail, label: c.email, value: business.email, href: `mailto:${business.email}`, ltr: true },
    { icon: MapPin, label: c.office, value: l(business.office), href: business.directions, ltr: false },
  ];
  const label = "block text-sm font-semibold";
  return <>
    <section className="bg-primary text-primary-foreground"><div className="page-container py-16 md:py-24"><p className="eyebrow text-accent">{c.eyebrow}</p><h1 className="mt-4 font-display text-4xl md:text-6xl">{c.title}</h1><p className="mt-5 max-w-2xl leading-8 text-primary-foreground/80">{c.intro}</p></div></section>
    <section className="section-space"><div className="page-container grid gap-8 lg:grid-cols-[.85fr_1.15fr]">
      <div className="card-surface h-fit p-6 md:p-8"><h2 className="font-display text-2xl">{c.reachTitle}</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">{c.reachText}</p>
        <div className="mt-6 divide-y divide-border">{contacts.map(({ icon: Icon, label: lab, value, href, ltr }) => <div key={lab} className="flex min-w-0 items-start gap-3 py-4"><Icon className="mt-1 h-5 w-5 shrink-0 text-secondary" /><div className="min-w-0 flex-1"><p className="text-xs font-bold text-muted-foreground">{lab}</p><a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel={href.startsWith("http") ? "noreferrer" : undefined} className="mt-1 block break-words text-sm font-semibold leading-6 hover:text-secondary">{ltr ? <Ltr>{value}</Ltr> : value}</a></div><CopyButton value={value} label={lab} /></div>)}</div>
        <Button asChild variant="outline" className="mt-5"><a href={business.directions} target="_blank" rel="noreferrer"><MapPin /> {c.directions}</a></Button>
      </div>
      <div className="card-surface p-6 md:p-8"><h2 className="font-display text-2xl">{c.formTitle}</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">{c.formText}</p>
        <form onSubmit={submit} className="mt-7 grid gap-5 sm:grid-cols-2">
          <label className={label}>{c.name} <span className="text-destructive">*</span><input className="field mt-2 min-h-12" name="name" required autoComplete="name" /></label>
          <label className={label}>{c.phoneField} <span className="text-destructive">*</span><input className="field mt-2 min-h-12 text-start" dir="ltr" name="phone" type="tel" required autoComplete="tel" pattern="[0-9+\-\s]{10,15}" placeholder="03XX-XXXXXXX" /></label>
          <label className={label}>{c.package} <span className="text-destructive">*</span><select className="field mt-2 min-h-12" name="package" required defaultValue=""><option value="" disabled>{c.selectPackage}</option>{packages.map((p) => <option key={p.id} value={p.name.en}>{l(p.name)}</option>)}<option value="Hajj guidance">{c.hajj}</option><option value="Not sure yet">{c.notSure}</option></select></label>
          <label className={label}>{c.travellers} <span className="text-destructive">*</span><input className="field mt-2 min-h-12" name="travellers" type="number" inputMode="numeric" min="1" max="100" required defaultValue="1" /></label>
          <label className={`${label} sm:col-span-2`}>{c.month} <span className="text-destructive">*</span><input className="field mt-2 min-h-12" name="month" type="month" required /></label>
          <label className={`${label} sm:col-span-2`}>{c.message} <span className="font-normal text-muted-foreground">{c.optional}</span><textarea className="field mt-2 min-h-32 resize-y" name="message" placeholder={c.messagePlaceholder} /></label>
          <div className="sm:col-span-2"><Button type="submit" variant="gold" size="lg" className="w-full sm:w-auto"><Send className="rtl:-scale-x-100" /> {c.submit}</Button></div>
        </form>
      </div>
    </div></section>
    <section id="how-to-pay" className="scroll-mt-24 pb-20"><div className="page-container max-w-3xl"><PaymentDetails /></div></section>
  </>;
}
