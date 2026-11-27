/**
 * DEMO BRANCH ONLY (ux/admin-demo) – never merge into main.
 *
 * Lets a reviewer open /admin without signing in, on made-up data: about 100 enquiries, invoices and tickets a
 * month for a year, with payments, agency bills and vouchers. Every request the app would send to Supabase is
 * answered inside the browser by the same in-memory stand-in the browser tests use (e2e/fake-backend.ts), so no
 * database – staging or live – is ever contacted, and nothing a reviewer does leaves their browser tab.
 * Reloading the page starts again from the same data.
 *
 * Switched off in Vercel's production build (__DEPLOY_ENV__ = "production"), so even a mistaken merge or
 * production deploy would keep the normal sign-in and real database.
 */
import { ADMIN_EMAIL, FakeBackend } from "./fake-backend";
import { FAKE_SUPABASE_KEY, FAKE_SUPABASE_URL } from "./fake-env";
import { addVolume } from "./demo-data";

declare const __DEPLOY_ENV__: string | undefined;
const deployEnv = typeof __DEPLOY_ENV__ === "undefined" ? "" : __DEPLOY_ENV__;
export const ADMIN_DEMO = deployEnv !== "production";
export const DEMO_URL = FAKE_SUPABASE_URL;
export const DEMO_KEY = FAKE_SUPABASE_KEY;

let backend: FakeBackend | undefined;
type Fulfil = { status?: number; headers?: Record<string, string>; contentType?: string; body?: string };

/** Answers a request to the demo address from the in-memory data. */
export async function demoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  if (!backend) {
    backend = new FakeBackend();
    addVolume(backend);
  }
  const body = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
  return new Promise<Response>((resolve) => {
    const route = {
      request: () => ({ url: () => req.url, method: () => req.method, postData: () => body, headers: () => headers }),
      fulfill: async (r: Fulfil) => {
        const h = new Headers(r.headers ?? {});
        if (r.contentType) h.set("content-type", r.contentType);
        const empty = r.status === 204 || r.status === 304 || req.method === "HEAD";
        resolve(new Response(empty ? null : (r.body ?? ""), { status: r.status ?? 200, headers: h }));
      },
    };
    // The stand-in was written for Playwright's route object; this is the same shape.
    void backend!.handle(route as unknown as Parameters<FakeBackend["handle"]>[0]);
  });
}

/** Signs the browser in as the demo admin and sends every request for the demo address to demoFetch. */
export function installDemo() {
  if (!ADMIN_DEMO || typeof window === "undefined" || (window as { __khDemo?: boolean }).__khDemo) return;
  (window as { __khDemo?: boolean }).__khDemo = true;
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return url.startsWith(DEMO_URL) ? demoFetch(input, init) : real(input, init);
  };
  try {
    const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
    const user = { id: "u1", email: ADMIN_EMAIL, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("kh-admin-auth", JSON.stringify({ access_token: "demo", refresh_token: "demo", expires_in: 30 * 86400, expires_at: exp, token_type: "bearer", user }));
  } catch {
    /* storage blocked: the sign-in form still accepts any email and password here */
  }
  const show = () => {
    if (document.getElementById("kh-demo-banner")) return;
    const b = document.createElement("div");
    b.id = "kh-demo-banner";
    b.setAttribute("role", "note");
    b.textContent = "Demo copy with made-up data – not connected to any database. Changes stay in this tab and reset when you reload.";
    b.style.cssText = "background:#7a1f1f;color:#fff;font:600 12px/1.4 system-ui,sans-serif;padding:4px 10px;text-align:center";
    document.body.prepend(b); // in the page flow, so it never covers the app's own bars
  };
  if (document.body) show();
  else addEventListener("DOMContentLoaded", show);
}
