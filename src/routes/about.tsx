import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, HeartHandshake, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CtaBand } from "@/components/site-shell";
import { business } from "@/lib/site-data";
import madinah from "@/assets/madinah.jpg";

export const Route = createFileRoute("/about")({
  head: () => ({ meta: [
    { title: "About Our Licensed Umrah Agency | Karwan-e-Hasnat" },
    { name: "description", content: "Meet Karwan-e-Hasnat Travel & Tours, government-licensed Umrah and Hajj travel agency on 6th Road, Rawalpindi, led by Safdar Abbasi." },
    { property: "og:title", content: "About Karwan-e-Hasnat Travel & Tours" },
    { property: "og:description", content: "A licensed Rawalpindi agency supporting families and groups on their pilgrimage journey." },
    { property: "og:type", content: "website" }, { property: "og:url", content: "/about" }, { name: "twitter:card", content: "summary_large_image" },
  ], links: [{ rel: "canonical", href: "/about" }] }), component: About,
});

function About() { return <>
  <section className="relative isolate flex min-h-[390px] items-end overflow-hidden text-primary-foreground md:min-h-[480px]"><img src={madinah} alt="Green dome and minarets of Masjid an-Nabawi in Madinah" width={1600} height={1008} fetchPriority="high" className="absolute inset-0 -z-20 h-full w-full object-cover" /><div className="hero-shade absolute inset-0 -z-10" /><div className="page-container pb-14 pt-24"><p className="eyebrow text-accent">A journey of trust</p><h1 className="mt-4 max-w-2xl font-display text-4xl md:text-6xl">About Karwan-e-Hasnat</h1><p className="mt-4 max-w-xl leading-7 text-primary-foreground/90">Personal care for a journey that means everything.</p></div></section>
  <section className="section-space"><div className="page-container grid gap-12 lg:grid-cols-[.65fr_1fr]"><div><p className="eyebrow text-secondary">Our story</p><h2 className="mt-3 font-display text-3xl md:text-5xl">From Rawalpindi, with you every step.</h2></div><div className="space-y-5 text-base leading-8 text-muted-foreground"><p>Karwan-e-Hasnat Travel & Tours is a government-licensed Umrah and Hajj travel agency based on 6th Road, Rawalpindi. We plan pilgrimages for families, first-time travellers and community groups, bringing the practical details together so you can focus on the purpose of your journey.</p><p>From booking until you are safely home, we’re reachable on WhatsApp. Our Chief Executive, <strong className="text-foreground">{business.chiefExecutive}</strong>, oversees every group departure personally.</p><Button asChild variant="gold" size="lg"><Link to="/contact">Get in touch <ArrowRight /></Link></Button></div></div></section>
  <section className="section-space bg-muted"><div className="page-container"><p className="eyebrow text-secondary">What matters to us</p><h2 className="mt-3 font-display text-3xl md:text-5xl">Care you can count on</h2><div className="mt-9 grid gap-5 md:grid-cols-3">{[{ icon: BadgeCheck, title: "A licensed agency", text: `Government licence ${business.licence}. Book with a local team you can reach and visit.` }, { icon: HeartHandshake, title: "Straight answers on price", text: "Every quote lists the hotel, flight and transfers so you know what is included." }, { icon: MessageCircle, title: "Someone to call", text: "A named contact before departure and in Saudi Arabia, when questions matter most." }].map(({ icon: Icon, title, text }) => <div key={title} className="card-surface p-7"><Icon className="h-8 w-8 text-secondary" /><h3 className="mt-6 font-display text-2xl">{title}</h3><p className="mt-3 text-sm leading-7 text-muted-foreground">{text}</p></div>)}</div></div></section>
  <CtaBand />
  </>; }