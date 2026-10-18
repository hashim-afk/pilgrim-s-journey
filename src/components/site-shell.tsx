import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, MessageCircle, Phone, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { business } from "@/lib/site-data";
import { Ltr, useI18n } from "@/i18n/context";
import logo from "@/assets/logo.png";

const navItems = [
  { key: "home", to: "/" },
  { key: "about", to: "/about" },
  { key: "packages", to: "/packages" },
  { key: "hotels", to: "/hotels" },
  { key: "guides", to: "/guides" },
  { key: "contact", to: "/contact" },
] as const;

function isActive(pathname: string, to: string) {
  return to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
}

export function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div role="group" aria-label={t.nav.language} className={`inline-flex items-center rounded-md border border-border bg-card p-1 ${className}`}>
      <button type="button" onClick={() => setLang("en")} aria-pressed={lang === "en"} lang="en" className={`min-h-9 rounded px-3 text-sm font-bold ltr-text ${lang === "en" ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"}`}>English</button>
      <button type="button" onClick={() => setLang("ur")} aria-pressed={lang === "ur"} lang="ur" className={`min-h-9 rounded px-3 font-urdu text-sm ${lang === "ur" ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"}`}>اردو</button>
    </div>
  );
}

export function SiteShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { t, l, dir } = useI18n();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-card focus:px-4 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-50 border-b border-border/70 bg-background/95 backdrop-blur">
        <div className="page-container flex h-20 items-center justify-between gap-3">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <img src={logo} alt={t.brand.logoAlt} width={384} height={384} className="h-14 w-14 shrink-0 object-contain" />
            <span className="min-w-0 leading-tight">
              <strong className="block truncate font-display text-lg text-primary">{t.brand.name}</strong>
              <span className="eyebrow block text-[11px] text-muted-foreground">{t.brand.tagline}</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-6 lg:flex" aria-label={t.nav.main}>
            {navItems.map((item) => (
              <Link key={item.to} to={item.to} className={`nav-link ${isActive(pathname, item.to) ? "nav-link-active" : ""}`}>{t.nav[item.key]}</Link>
            ))}
          </nav>
          <div className="hidden items-center gap-3 lg:flex">
            <LanguageToggle />
            <Button asChild variant="gold"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> <span className="hidden xl:inline">{t.common.whatsappUs}</span></a></Button>
          </div>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-expanded={open} aria-label={open ? t.nav.closeMenu : t.nav.openMenu} onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </Button>
        </div>
        {open && (
          <nav className="max-h-[calc(100vh-5rem)] overflow-y-auto border-t border-border bg-background px-5 py-5 lg:hidden" aria-label={t.nav.mobile}>
            <div className="mx-auto flex max-w-xl flex-col gap-1">
              <div className="mb-3 flex items-center gap-3 rounded-md bg-muted p-3">
                <img src={logo} alt="" width={384} height={384} className="h-12 w-12 shrink-0 object-contain" />
                <LanguageToggle className="ms-auto" />
              </div>
              {navItems.map((item) => <Link key={item.to} to={item.to} className={`flex min-h-12 items-center rounded-md px-4 font-semibold ${isActive(pathname, item.to) ? "bg-secondary/10 text-primary" : "text-foreground"}`}>{t.nav[item.key]}</Link>)}
              <Button asChild variant="gold" size="lg" className="mt-3"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.common.whatsappUs}</a></Button>
            </div>
          </nav>
        )}
      </header>
      <main id="main">{children}</main>
      <footer className="bg-primary text-primary-foreground">
        <div className="page-container grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.2fr_.8fr_1fr]">
          <div>
            <div className="flex items-center gap-3"><span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background"><img src={logo} alt={t.brand.logoAlt} width={384} height={384} loading="lazy" className="h-[88%] w-[88%] object-contain" /></span><div><p className="font-display text-xl">{t.brand.name}</p><p className="text-sm text-primary-foreground/75">{t.brand.tagline}</p></div></div>
            <p className="mt-5 max-w-sm text-sm leading-7 text-primary-foreground/80">{t.footer.about}</p>
            <p className="mt-3 text-sm font-bold text-accent">{t.common.licence} <Ltr>{business.licence}</Ltr></p>
          </div>
          <div><h2 className="font-display text-lg">{t.footer.contact}</h2><address className="mt-4 space-y-2 text-sm not-italic leading-6 text-primary-foreground/80"><p>{l(business.office)}</p><p><a className="hover:text-accent" href={`tel:${business.phone.replaceAll("-", "")}`}><Ltr>{business.phone}</Ltr></a></p><p><Ltr>{business.whatsapp.join(" · ")}</Ltr></p><a className="break-all hover:text-accent" href={`mailto:${business.email}`}><Ltr>{business.email}</Ltr></a></address></div>
          <div><h2 className="font-display text-lg">{t.footer.quickLinks}</h2><div className="mt-3 grid text-sm text-primary-foreground/80">{[...navItems, { key: "gallery" as const, to: "/gallery" as const }].map((item) => <Link key={item.to} to={item.to} className="flex min-h-10 w-fit items-center hover:text-accent">{t.nav[item.key]}</Link>)}</div></div>
          <div><h2 className="font-display text-lg">{t.footer.guides}</h2><div className="mt-3 grid text-sm text-primary-foreground/80">
            <Link to="/guides/umrah-step-by-step" className="flex min-h-10 items-center hover:text-accent">{t.guides.items.stepByStep.title}</Link>
            <Link to="/guides/umrah-packing-list" className="flex min-h-10 items-center hover:text-accent">{t.guides.items.packing.title}</Link>
            <Link to="/guides/umrah-with-elderly-parents" className="flex min-h-10 items-center hover:text-accent">{t.guides.items.elderly.title}</Link>
          </div></div>
        </div>
        <div className="border-t border-primary-foreground/15"><div className="page-container pb-24 pt-5 text-xs text-primary-foreground/70 sm:pb-5">© <Ltr>{new Date().getFullYear()}</Ltr> {t.footer.rights}</div></div>
      </footer>
      <Button asChild variant="whatsapp" size="floating" className="fixed bottom-4 end-4 z-40 shadow-xl sm:bottom-6 sm:end-6" aria-label={t.common.whatsappChat}><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /></a></Button>
      <Toaster position="top-center" richColors dir={dir} />
    </div>
  );
}

export function CtaBand() {
  const { t } = useI18n();
  return <section className="bg-accent"><div className="page-container flex flex-col items-start justify-between gap-6 py-12 md:flex-row md:items-center"><div><p className="eyebrow text-primary">{t.cta.eyebrow}</p><h2 className="mt-2 font-display text-3xl text-primary md:text-4xl">{t.cta.title}</h2></div><div className="flex flex-wrap gap-3"><Button asChild variant="navy" size="lg"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.cta.whatsapp}</a></Button><Button asChild variant="navyOutline" size="lg"><a href={`tel:${business.phone.replaceAll("-", "")}`}><Phone /> {t.common.call} <Ltr>{business.phone}</Ltr></a></Button></div></div></section>;
}

/** Shared section heading. */
export function SectionHeading({ eyebrow, title, text, className = "" }: { eyebrow: string; title: string; text?: string; className?: string }) {
  return <div className={`max-w-2xl ${className}`}><p className="eyebrow text-secondary">{eyebrow}</p><h2 className="mt-3 font-display text-3xl md:text-5xl">{title}</h2>{text && <p className="mt-4 leading-7 text-muted-foreground">{text}</p>}</div>;
}
