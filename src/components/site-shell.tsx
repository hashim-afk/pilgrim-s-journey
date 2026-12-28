import { Link, useRouterState } from "@tanstack/react-router";
import { Facebook, Instagram, Menu, MessageCircle, Phone, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { useContent } from "@/lib/content";
import { business } from "@/lib/site-data";
import { Ltr, useI18n, type Lang } from "@/i18n/context";
// No background, for the site's light header and footer. The admin keeps logo.png: its phone top bar is navy, where
// the logo's navy lettering would disappear.
import logo from "@/assets/logo-transparent.png";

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

/** Real links, so search engines can follow them to the other language; a full page load on purpose (src/router.tsx). */
export function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, hrefFor, rememberLang, t } = useI18n();
  const item = (l: Lang, label: string, font: string) => (
    <a href={hrefFor(l)} hrefLang={l} lang={l} onClick={(e) => { rememberLang(l); e.currentTarget.hash = window.location.hash; }} aria-current={lang === l ? "true" : undefined} className={`inline-flex min-h-11 items-center rounded-md px-4 text-sm ${font} transition-colors lg:min-h-8 lg:px-3 ${lang === l ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{label}</a>
  );
  return (
    <div role="group" aria-label={t.nav.language} className={`inline-flex items-center gap-1 rounded-[10px] bg-muted p-1 ${className}`}>
      {item("en", "English", "font-medium ltr-text")}
      {item("ur", "اردو", "font-urdu")}
    </div>
  );
}

export function SiteShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { t, l, dir } = useI18n();
  // The gallery is linked once it has photos; until then the page only says they are coming.
  const { gallery } = useContent();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-card focus:px-4 focus:py-2">{t.common.skip}</a>
      <header className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur">
        <div className="page-container flex h-16 items-center justify-between gap-4">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <img src={logo} alt={t.brand.logoAlt} width={384} height={384} className="h-10 w-10 shrink-0 object-contain" />
            <span className="brand-lines min-w-0 leading-tight">
              <strong className="block truncate text-[17px] font-semibold text-foreground">{t.brand.name}</strong>
              <span className="block text-xs text-muted-foreground">{t.brand.tagline}</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-7 lg:flex" aria-label={t.nav.main}>
            {navItems.map((item) => (
              <Link key={item.to} to={item.to} className={`nav-link ${isActive(pathname, item.to) ? "nav-link-active" : ""}`}>{t.nav[item.key]}</Link>
            ))}
          </nav>
          <div className="hidden items-center gap-3 lg:flex">
            <LanguageToggle />
            <Button asChild variant="navy" className="h-10 px-4"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> <span className="hidden xl:inline">{t.common.whatsappUs}</span></a></Button>
          </div>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-expanded={open} aria-label={open ? t.nav.closeMenu : t.nav.openMenu} onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </Button>
        </div>
        {open && (
          <nav className="max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-border bg-background px-5 py-5 lg:hidden" aria-label={t.nav.mobile}>
            <div className="mx-auto flex max-w-xl flex-col gap-1">
              <div className="mb-3 flex items-center gap-3">
                <LanguageToggle />
              </div>
              {navItems.map((item) => <Link key={item.to} to={item.to} className={`flex min-h-12 items-center rounded-lg px-4 font-medium ${isActive(pathname, item.to) ? "bg-muted text-primary" : "text-foreground"}`}>{t.nav[item.key]}</Link>)}
              <Button asChild variant="navy" size="lg" className="mt-3"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.common.whatsappUs}</a></Button>
            </div>
          </nav>
        )}
      </header>
      <main id="main">{children}</main>
      <footer className="border-t border-border bg-muted/60">
        <div className="page-container grid gap-10 py-16 sm:grid-cols-2 lg:grid-cols-[1.4fr_1.2fr_.8fr_1fr]">
          <div>
            <div className="flex items-center gap-3"><img src={logo} alt={t.brand.logoAlt} width={384} height={384} loading="lazy" className="h-11 w-11 shrink-0 object-contain" /><div><p className="font-semibold">{t.brand.name}</p><p className="text-sm text-muted-foreground">{t.brand.tagline}</p></div></div>
            <p className="mt-5 max-w-sm text-sm leading-6 text-muted-foreground">{t.footer.about}</p>
            <p className="mt-4 text-sm text-muted-foreground">{t.common.licence} <Ltr className="font-mono text-foreground">{business.licence}</Ltr></p>
            <SocialLinks className="mt-5" />
          </div>
          <div><h2 className="text-sm font-semibold">{t.footer.contact}</h2><address className="mt-4 space-y-2 text-sm not-italic leading-6 text-muted-foreground"><p>{l(business.office)}</p><p><a className="hover:text-foreground" href={`tel:${business.phone.replaceAll("-", "")}`}><Ltr>{business.phone}</Ltr></a></p>{business.whatsapp.map((n) => <p key={n}>{t.contact.whatsapp} <Ltr>{n}</Ltr></p>)}<a className="break-all hover:text-foreground" href={`mailto:${business.email}`}><Ltr>{business.email}</Ltr></a></address></div>
          <div><h2 className="text-sm font-semibold">{t.footer.quickLinks}</h2><div className="mt-3 grid text-sm text-muted-foreground">{[...navItems, ...(gallery.length > 0 ? [{ key: "gallery" as const, to: "/gallery" as const }] : [])].map((item) => <Link key={item.to} to={item.to} className="flex min-h-10 w-fit items-center hover:text-foreground">{t.nav[item.key]}</Link>)}<Link to="/umrah-rawalpindi-islamabad" className="flex min-h-10 w-fit items-center hover:text-foreground">{t.local.link}</Link></div></div>
          <div><h2 className="text-sm font-semibold">{t.footer.guides}</h2><div className="mt-3 grid text-sm text-muted-foreground">
            <Link to="/guides/umrah-visa-from-pakistan" className="flex min-h-10 items-center hover:text-foreground">{t.guides.items.visa.title}</Link>
            <Link to="/guides/umrah-step-by-step" className="flex min-h-10 items-center hover:text-foreground">{t.guides.items.stepByStep.title}</Link>
            <Link to="/guides/umrah-packing-list" className="flex min-h-10 items-center hover:text-foreground">{t.guides.items.packing.title}</Link>
            <Link to="/guides/umrah-with-elderly-parents" className="flex min-h-10 items-center hover:text-foreground">{t.guides.items.elderly.title}</Link>
          </div></div>
        </div>
        <div className="border-t border-border"><div className="page-container flex flex-wrap items-center gap-x-4 pb-24 pt-5 text-xs text-muted-foreground sm:pb-5"><span>© <Ltr>{new Date().getFullYear()}</Ltr> {t.footer.rights}</span><Link to="/privacy" className="inline-flex min-h-11 items-center underline-offset-4 hover:text-foreground hover:underline">{t.privacy.link}</Link></div></div>
      </footer>
      <Button asChild variant="whatsapp" size="floating" className="fixed bottom-4 end-4 z-40 shadow-lg sm:bottom-6 sm:end-6" aria-label={t.common.whatsappChat}><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /></a></Button>
      <Toaster position="top-center" richColors dir={dir} />
    </div>
  );
}

const socials = [
  { key: "facebook", icon: Facebook, href: business.facebook },
  { key: "instagram", icon: Instagram, href: business.instagram },
] as const;

/** The agency's social pages. A page without an address in site-data.ts is left out. */
export function SocialLinks({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  return (
    <ul aria-label={t.common.followUs} className={`flex flex-wrap gap-3 ${className}`}>
      {socials.filter((s) => s.href).map(({ key, icon: Icon, href }) => (
        <li key={key}><Button asChild variant="outline"><a href={href} target="_blank" rel="noreferrer"><Icon /> {t.common[key]}</a></Button></li>
      ))}
    </ul>
  );
}

export function CtaBand() {
  const { t } = useI18n();
  return <section className="border-t border-border"><div className="page-container flex flex-col items-start justify-between gap-6 py-16 md:flex-row md:items-center"><h2 className="display-lg max-w-xl">{t.cta.title}</h2><div className="flex flex-wrap gap-3"><Button asChild variant="navy" size="lg"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.cta.whatsapp}</a></Button><Button asChild variant="quiet" size="lg"><a href={`tel:${business.phone.replaceAll("-", "")}`}><Phone /> {t.common.call} <Ltr>{business.phone}</Ltr></a></Button></div></div></section>;
}

/** Shared section heading. The small label above the heading was dropped in the Dec 2026 redesign (the heading
 * says it); `eyebrow` stays accepted so callers keep compiling. */
export function SectionHeading({ title, text, className = "" }: { eyebrow?: string; title: string; text?: string; className?: string }) {
  return <div className={`max-w-2xl ${className}`}><h2 className="display-lg">{title}</h2>{text && <p className="mt-4 leading-7 text-muted-foreground">{text}</p>}</div>;
}

/** Page header for the inner pages: heading and one line on paper, with an optional photo beside them. */
export function PageHeader({ title, intro, image, imageSrcSet, imageAlt, children }: { title: string; intro?: string; image?: string; imageSrcSet?: string; imageAlt?: string; children?: ReactNode }) {
  return (
    <section className="border-b border-border">
      <div className={`page-container grid items-center gap-10 py-14 md:py-20 ${image ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" : ""}`}>
        <div className="min-w-0 max-w-2xl">
          {children}
          <h1 className="display-xl">{title}</h1>
          {intro && <p className="mt-5 max-w-xl text-lg leading-8 text-muted-foreground">{intro}</p>}
        </div>
        {image && <img src={image} srcSet={imageSrcSet} sizes={imageSrcSet ? "(min-width: 1024px) 52vw, 100vw" : undefined} alt={imageAlt ?? ""} width={1600} height={1008} fetchPriority="high" className="aspect-[16/10] w-full rounded-2xl object-cover" />}
      </div>
    </section>
  );
}
