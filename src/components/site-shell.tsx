import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, MessageCircle, Phone, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { business } from "@/lib/site-data";
import logo from "@/assets/logo.png";

const nav = [
  { label: "Home", to: "/" },
  { label: "About", to: "/about" },
  { label: "Packages", to: "/packages" },
  { label: "Contact Us", to: "/contact" },
] as const;

export function SiteShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 border-b border-border/70 bg-background/95 backdrop-blur">
        <div className="page-container flex h-20 items-center justify-between gap-4">
          <Link to="/" className="flex min-w-0 items-center gap-3" onClick={() => setOpen(false)}>
            <img src={logo} alt="Karwan-e-Hasnat logo" width={384} height={384} className="h-14 w-14 shrink-0 object-contain" />
            <span className="min-w-0 leading-tight">
              <strong className="block truncate font-display text-lg text-primary">Karwan-e-Hasnat</strong>
              <span className="block text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Travel & Tours</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-7 lg:flex" aria-label="Main navigation">
            {nav.map((item) => (
              <Link key={item.to} to={item.to} className={`nav-link ${pathname === item.to ? "nav-link-active" : ""}`}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="hidden lg:block">
            <Button asChild variant="gold" size="lg"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp Us</a></Button>
          </div>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </Button>
        </div>
        {open && (
          <nav className="border-t border-border bg-background px-5 py-5 lg:hidden" aria-label="Mobile navigation">
            <div className="mx-auto flex max-w-xl flex-col gap-2">
              {nav.map((item) => <Link key={item.to} to={item.to} onClick={() => setOpen(false)} className={`rounded-md px-4 py-3 font-semibold ${pathname === item.to ? "bg-secondary/10 text-secondary" : "text-foreground"}`}>{item.label}</Link>)}
              <Button asChild variant="gold" className="mt-2"><a href={business.whatsappUrl}><MessageCircle /> WhatsApp Us</a></Button>
            </div>
          </nav>
        )}
      </header>
      <main>{children}</main>
      <footer className="bg-primary text-primary-foreground">
        <div className="page-container grid gap-10 py-14 md:grid-cols-[1.25fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-3"><span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background"><img src={logo} alt="" width={384} height={384} loading="lazy" className="h-[88%] w-[88%] object-contain" /></span><div><p className="font-display text-xl">Karwan-e-Hasnat</p><p className="text-sm text-primary-foreground/70">Travel & Tours</p></div></div>
            <p className="mt-5 max-w-sm text-sm leading-7 text-primary-foreground/75">Government-licensed Umrah and Hajj travel support from Rawalpindi.</p>
            <p className="mt-3 text-sm font-bold text-accent">Govt. Licence {business.licence}</p>
          </div>
          <div><h2 className="font-display text-lg">Contact</h2><address className="mt-4 space-y-2 text-sm not-italic leading-6 text-primary-foreground/75"><p>{business.office}</p><p>{business.phone}</p><p>{business.whatsapp.join(" · ")}</p><a className="break-all hover:text-accent" href={`mailto:${business.email}`}>{business.email}</a></address></div>
          <div><h2 className="font-display text-lg">Quick links</h2><div className="mt-4 grid gap-3 text-sm text-primary-foreground/75">{nav.map((item) => <Link key={item.to} to={item.to} className="w-fit hover:text-accent">{item.label}</Link>)}</div></div>
        </div>
        <div className="border-t border-primary-foreground/15"><div className="page-container py-5 text-xs text-primary-foreground/60">© {new Date().getFullYear()} Karwan-e-Hasnat Travel & Tours. All rights reserved.</div></div>
      </footer>
      <Button asChild variant="whatsapp" size="floating" className="fixed bottom-5 right-5 z-40 shadow-xl" aria-label="Chat on WhatsApp"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /></a></Button>
      <Toaster position="top-center" richColors />
    </div>
  );
}

export function CtaBand() {
  return <section className="bg-accent"><div className="page-container flex flex-col items-start justify-between gap-6 py-12 md:flex-row md:items-center"><div><p className="eyebrow text-primary">Begin your journey</p><h2 className="mt-2 font-display text-3xl text-primary md:text-4xl">Ready to book your Umrah?</h2></div><div className="flex flex-wrap gap-3"><Button asChild variant="navy" size="lg"><a href={business.whatsappUrl}><MessageCircle /> WhatsApp us</a></Button><Button asChild variant="navyOutline" size="lg"><a href={`tel:${business.phone.replaceAll("-", "")}`}><Phone /> Call {business.phone}</a></Button></div></div></section>;
}