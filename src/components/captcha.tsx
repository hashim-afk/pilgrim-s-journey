import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { business } from "@/lib/site-data";
import { SUPABASE_TARGET } from "@/lib/supabase-config";
import { useI18n } from "@/i18n/context";

/**
 * Cloudflare Turnstile, the captcha on the enquiry form. The answer (token) is checked by the submit-enquiry function;
 * nothing here decides anything. A token works once and for 5 minutes; Turnstile replaces expired ones by itself.
 */
type Turnstile = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
type TurnstileWindow = Window & { turnstile?: Turnstile };

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** Cloudflare's public test key: always passes, on any address. The real key only works on the live website. */
const TEST_KEY = "1x00000000000000000000AA";
const siteKey =
  SUPABASE_TARGET.source === "production-default" ? business.turnstileSiteKey : TEST_KEY;
/** How long a retry waits for a new token (the visitor may be asked to tick the box again). */
const WAIT_MS = 60_000;

let loading: Promise<Turnstile> | null = null;
function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.async = true;
    script.src = SCRIPT;
    script.onload = () => {
      const api = (window as TurnstileWindow).turnstile;
      if (api) resolve(api);
      else reject(new Error("Turnstile did not start"));
    };
    script.onerror = () => reject(new Error("Turnstile did not load"));
    document.head.append(script);
  }).catch((e: unknown) => {
    loading = null; // the next visit to the page tries again
    throw e;
  });
  return loading;
}

export type CaptchaHandle = {
  ready: () => boolean;
  /** Hands over the token and starts on the next one. Without one, waits for it. */
  take: () => Promise<string>;
};

export function Captcha({ ref }: { ref: Ref<CaptchaHandle> }) {
  const { t, lang } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const token = useRef<string | null>(null);
  const waiting = useRef<((token: string) => void) | null>(null);
  const reset = useRef<() => void>(() => {});
  const [state, setState] = useState<"working" | "ready" | "error">("working");

  useImperativeHandle(ref, () => {
    const hand = (value: string) => {
      token.current = null;
      setState("working");
      reset.current();
      return value;
    };
    return {
      ready: () => token.current !== null,
      take: () =>
        token.current !== null
          ? Promise.resolve(hand(token.current))
          : new Promise((resolve, reject) => {
              const timer = setTimeout(() => {
                waiting.current = null;
                reject(new Error("No captcha answer"));
              }, WAIT_MS);
              waiting.current = (value) => {
                clearTimeout(timer);
                waiting.current = null;
                resolve(hand(value));
              };
            }),
    };
  }, []);

  useEffect(() => {
    let gone = false;
    let remove = () => {};
    loadTurnstile().then(
      (api) => {
        if (gone || !box.current) return;
        const id = api.render(box.current, {
          sitekey: siteKey,
          action: "enquiry",
          // Turnstile has no Urdu; the line above the box explains it in Urdu.
          language: lang === "ur" ? "en" : lang,
          theme: "light",
          size: "flexible",
          callback: (value: string) => {
            token.current = value;
            setState("ready");
            waiting.current?.(value);
          },
          "expired-callback": () => {
            token.current = null;
            setState("working");
          },
          "error-callback": () => {
            token.current = null;
            setState("error");
            return true; // handled here; Turnstile keeps trying by itself
          },
          "unsupported-callback": () => setState("error"),
        });
        reset.current = () => api.reset(id);
        remove = () => api.remove(id);
      },
      (e: unknown) => {
        console.error("Captcha", e);
        if (!gone) setState("error");
      },
    );
    return () => {
      gone = true;
      remove();
    };
  }, [lang]);

  return (
    <div data-captcha={state}>
      <p className="text-sm font-medium">{t.contact.captcha}</p>
      <div ref={box} dir="ltr" className="mt-2 min-h-[65px] max-w-[400px]" />
      <p
        role="status"
        className={state === "error" ? "mt-2 text-sm leading-6 text-destructive" : "sr-only"}
      >
        {state === "error" ? t.contact.captchaError : ""}
      </p>
    </div>
  );
}
