import { business } from "./site-data";

/**
 * Google Analytics (visitor numbers for the public website). Off while business.googleAnalyticsId is empty.
 * - Runs only on the live address (business.siteUrl), so tests, previews and the old address are never counted.
 * - Never runs in /admin, which holds customer records.
 * - No advertising features. We never send names, phone numbers or messages: the enquiry's WhatsApp link contains
 *   them, so WhatsApp clicks are counted here without the link. For the same reason KEEP "Outbound clicks" switched
 *   off in Google Analytics (Admin > Data streams > Enhanced measurement): it would send the whole link to Google.
 */
type GtagWindow = Window & {
  dataLayer?: unknown[];
  [key: `ga-disable-${string}`]: boolean | undefined;
};

let started = false;

function gtag(..._args: unknown[]) {
  // Google's script reads the `arguments` object itself; a plain array is ignored.
  // eslint-disable-next-line prefer-rest-params
  (window as unknown as GtagWindow).dataLayer!.push(arguments);
}

export function analyticsAllowed(id: string, siteUrl: string, hostname: string) {
  return id !== "" && new URL(siteUrl).hostname === hostname;
}

/** What a clicked link counts as. Only the kind of link is ever sent, never its address. */
export function contactEvent(
  href: string,
): "whatsapp_click" | "phone_click" | "email_click" | null {
  if (/^https:\/\/wa\.me\//.test(href)) return "whatsapp_click";
  if (href.startsWith("tel:")) return "phone_click";
  if (href.startsWith("mailto:")) return "email_click";
  return null;
}

export function trackEvent(name: string) {
  if (started) gtag("event", name);
}

/** Call on every page change. Page views after the first are counted by Google's script itself. */
export function updateAnalytics(isAdmin: boolean) {
  const id = business.googleAnalyticsId;
  if (!analyticsAllowed(id, business.siteUrl, window.location.hostname)) return;
  const w = window as unknown as GtagWindow;
  w[`ga-disable-${id}`] = isAdmin;
  if (isAdmin || started) return;
  started = true;
  w.dataLayer = w.dataLayer ?? [];
  gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  gtag("js", new Date());
  gtag("config", id, { allow_google_signals: false, allow_ad_personalization_signals: false });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.append(script);
  document.addEventListener(
    "click",
    (e) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      const event = link && contactEvent(link.getAttribute("href") ?? "");
      if (event) trackEvent(event);
    },
    true,
  );
}
