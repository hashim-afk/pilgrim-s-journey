import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Check, Copy, Mail, MapPin, MessageCircle, Phone, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { business, packages } from "@/lib/site-data";

export const Route = createFileRoute("/contact")({
  head: () => ({ meta: [
    { title: "Contact Our Rawalpindi Umrah Agency | Karwan-e-Hasnat" },
    { name: "description", content: "Contact Karwan-e-Hasnat Travel & Tours on WhatsApp, by phone or at our 6th Road, Rawalpindi office. Send your Umrah enquiry today." },
    { property: "og:title", content: "Contact Karwan-e-Hasnat Travel & Tours" },
    { property: "og:description", content: "Talk to our Rawalpindi team about Umrah packages, departures and Hajj guidance." },
    { property: "og:type", content: "website" }, { property: "og:url", content: "/contact" }, { name: "twitter:card", content: "summary_large_image" },
  ], links: [{ rel: "canonical", href: "/contact" }] }), component: Contact,
});

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); toast.success(`${label} copied`); window.setTimeout(() => setCopied(false), 2000); }
    catch { toast.error("Unable to copy. Please select the text instead."); }
  }
  return <Button variant="ghost" size="icon" onClick={copy} aria-label={`Copy ${label}`} title={`Copy ${label}`} className="shrink-0">{copied ? <Check /> : <Copy />}</Button>;
}

function Contact() {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const message = ["Assalam-o-Alaikum, I would like to enquire about Umrah travel.", "", `Name: ${data.get("name")}`, `Phone/WhatsApp: ${data.get("phone")}`, `Package: ${data.get("package")}`, `Travellers: ${data.get("travellers")}`, `Preferred month: ${data.get("month")}`, `Message: ${data.get("message") || "—"}`].join("\n");
    window.open(`${business.whatsappUrl}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
    toast.success("Your enquiry is ready in WhatsApp. Please press send there.");
  }

  const contacts = [
    { icon: MessageCircle, label: "WhatsApp", value: business.whatsapp[0], href: business.whatsappUrl },
    { icon: MessageCircle, label: "WhatsApp (alternate)", value: business.whatsapp[1], href: "https://wa.me/923154488600" },
    { icon: Phone, label: "Phone", value: business.phone, href: `tel:${business.phone.replaceAll("-", "")}` },
    { icon: Mail, label: "Email", value: business.email, href: `mailto:${business.email}` },
    { icon: MapPin, label: "Office", value: business.office, href: business.directions },
  ];
  return <>
    <section className="bg-primary text-primary-foreground"><div className="page-container py-16 md:py-24"><p className="eyebrow text-accent">We’re here to help</p><h1 className="mt-4 font-display text-4xl md:text-6xl">Let’s talk about your journey.</h1><p className="mt-5 max-w-2xl leading-8 text-primary-foreground/75">Share your plans and we’ll help you find a way forward.</p></div></section>
    <section className="section-space"><div className="page-container grid gap-8 lg:grid-cols-[.85fr_1.15fr]">
      <div className="card-surface h-fit p-6 md:p-8"><h2 className="font-display text-2xl">Reach us directly</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">Visit our office in Rawalpindi or get in touch from wherever you are.</p><div className="mt-7 divide-y divide-border">{contacts.map(({ icon: Icon, label, value, href }) => <div key={label} className="flex min-w-0 items-start gap-3 py-4"><Icon className="mt-1 h-5 w-5 shrink-0 text-secondary" /><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">{label}</p><a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel={href.startsWith("http") ? "noreferrer" : undefined} className="mt-1 block break-words text-sm font-semibold leading-6 hover:text-secondary">{value}</a></div><CopyButton value={value} label={label} /></div>)}</div><Button asChild variant="outline" className="mt-5"><a href={business.directions} target="_blank" rel="noreferrer"><MapPin /> Get directions</a></Button></div>
      <div className="card-surface p-6 md:p-8"><h2 className="font-display text-2xl">Send an enquiry</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">Your details will open as a WhatsApp message for you to send.</p><form onSubmit={submit} className="mt-7 grid gap-5 sm:grid-cols-2">
        <label className="block text-sm font-semibold">Your name <span className="text-destructive">*</span><input className="field mt-2" name="name" required autoComplete="name" placeholder="Full name" /></label>
        <label className="block text-sm font-semibold">Phone / WhatsApp <span className="text-destructive">*</span><input className="field mt-2" name="phone" type="tel" required autoComplete="tel" minLength={10} placeholder="03XX XXXXXXX" /></label>
        <label className="block text-sm font-semibold">Package <span className="text-destructive">*</span><select className="field mt-2" name="package" required defaultValue=""><option value="" disabled>Select a package</option>{packages.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}<option value="Hajj guidance">Hajj guidance</option><option value="Not sure yet">Not sure yet</option></select></label>
        <label className="block text-sm font-semibold">Number of travellers <span className="text-destructive">*</span><input className="field mt-2" name="travellers" type="number" min="1" max="100" required defaultValue="1" /></label>
        <label className="block text-sm font-semibold sm:col-span-2">Preferred month <span className="text-destructive">*</span><input className="field mt-2" name="month" type="month" required /></label>
        <label className="block text-sm font-semibold sm:col-span-2">Message <span className="font-normal text-muted-foreground">(optional)</span><textarea className="field mt-2 min-h-32 resize-y" name="message" placeholder="Tell us about any preferences or questions" /></label>
        <div className="sm:col-span-2"><Button type="submit" variant="gold" size="lg" className="w-full sm:w-auto"><Send /> Continue to WhatsApp</Button></div>
      </form></div>
    </div></section>
  </>;
}