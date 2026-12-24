import { businessSchema, SITE_NAME, websiteSchema } from "@/lib/seo";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useLocation,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { SiteShell } from "@/components/site-shell";
import { LanguageProvider, langBootScript } from "@/i18n/context";
import { langOfHref } from "@/lib/site-paths";
import { business } from "@/lib/site-data";
import { updateAnalytics } from "@/lib/analytics";
import { ContentProvider, fetchSiteContent } from "@/lib/content";
import { Button } from "@/components/ui/button";

/** Both languages at once: these pages can appear before (or without) the visitor's language being known. */
function ProblemPage({ code, en, ur, children }: { code?: string; en: [string, string]; ur: [string, string]; children: ReactNode }) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-background px-4 py-16">
      <div className="max-w-md text-center">
        {code && <p className="font-mono text-sm text-muted-foreground">{code}</p>}
        <div lang="en" dir="ltr">
          <h1 className="mt-3 text-2xl font-semibold text-foreground">{en[0]}</h1>
          <p className="mt-2 leading-7 text-muted-foreground">{en[1]}</p>
        </div>
        <div lang="ur" dir="rtl" className="mt-6 font-urdu">
          <p className="text-xl font-semibold leading-loose text-foreground">{ur[0]}</p>
          <p className="mt-1 leading-loose text-muted-foreground">{ur[1]}</p>
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {children}
          <Button asChild variant="outline"><a href={business.whatsappUrl} target="_blank" rel="noreferrer">WhatsApp</a></Button>
        </div>
      </div>
    </div>
  );
}

function NotFoundComponent() {
  return (
    <ProblemPage
      code="404"
      en={["Page not found", "This page doesn't exist or has moved."]}
      ur={["صفحہ نہیں ملا", "یہ صفحہ ہٹا دیا گیا ہے یا اس کا پتا بدل گیا ہے۔"]}
    >
      <Button asChild><Link to="/">Home / <span lang="ur" className="font-urdu">ہوم</span></Link></Button>
    </ProblemPage>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <ProblemPage
      en={["This page didn't load", "Something went wrong on our side. Please try again, or message us on WhatsApp."]}
      ur={["صفحہ نہیں کھل سکا", "خرابی ہماری طرف سے ہے۔ دوبارہ کوشش کریں یا واٹس ایپ پر پیغام بھیج دیں۔"]}
    >
      <Button
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        Try again / <span lang="ur" className="font-urdu">دوبارہ کوشش کریں</span>
      </Button>
    </ProblemPage>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { title: SITE_NAME }, // pages set their own; this covers "page not found"
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: SITE_NAME },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // Google only shows an icon whose size is a multiple of 48, so 48 (in the .ico), 96 and 192.
      { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
      { rel: "icon", href: "/favicon.png", type: "image/png", sizes: "96x96" },
      { rel: "icon", href: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=Newsreader:opsz,wght@6..72,400;6..72,500&family=IBM+Plex+Mono:wght@400;500&family=Noto+Nastaliq+Urdu:wght@400..700&display=swap" },
    ],
    scripts: [{ children: langBootScript }, { type: "application/ld+json", children: JSON.stringify(businessSchema()) }, { type: "application/ld+json", children: JSON.stringify(websiteSchema()) }],
  }),
  // For the pages' titles and descriptions (match.context.lang in their head()).
  beforeLoad: ({ location }) => ({ lang: langOfHref(location.publicHref) }),
  // Editable content (packages, departures, prices…) comes from Supabase, with site-data.ts as fallback.
  loader: () => fetchSiteContent(),
  staleTime: 60_000,
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const lang = useRouterState({ select: (s) => langOfHref(s.location.publicHref) });
  return (
    <html lang={lang} dir={lang === "ur" ? "rtl" : "ltr"}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const content = Route.useLoaderData();
  const isAdmin = useLocation({ select: (l) => l.pathname.startsWith("/admin") });
  useEffect(() => updateAnalytics(isAdmin), [isAdmin]);

  return (
    <QueryClientProvider client={queryClient}>
      <ContentProvider value={content}>
        <LanguageProvider>{isAdmin ? <Outlet /> : <SiteShell><Outlet /></SiteShell>}</LanguageProvider>
      </ContentProvider>
    </QueryClientProvider>
  );
}
