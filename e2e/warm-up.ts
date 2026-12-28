/**
 * Global setup for playwright.config.ts: warm the dev server before any test starts.
 *
 * Why (D1, 2026-10-21): Vite's dev server compiles the app's code the first time a page asks for it. Playwright only
 * waits until /admin answers with HTML, so the first tests used to open the admin while that compiling was still
 * happening, four workers at once. Traces showed the admin's code was first requested about 7 s after the page opened
 * (3.5 s for a test run alone), which pushed "approve a quote, then undo it" just past its 10 s wait for the quote
 * (9.2 s, 9.9 s and 10.1 s in runs that started with it). A production build is compiled in advance, so this
 * is a property of the test server, not of the app.
 *
 * What it does: opens every public page and the signed-in admin (in-memory fake backend, as in the tests) once, and
 * waits until each one is actually ready: its main heading is visible and every file the page asked for has been
 * served. It changes no test, timeout or assertion. If a page never becomes ready, the run stops here with a clear
 * error instead of producing misleading test failures.
 *
 * Safety: same rules as the tests. Every request to a real Supabase project is blocked and fails the warm-up; the
 * app's Supabase requests go to the fake backend.
 */
import { chromium, type FullConfig } from "@playwright/test";
// Imported under another name: it is a Playwright helper, not a React hook (the hooks lint rule goes by the name).
import { FakeBackend, useFakeBackend as signInWithFakeBackend } from "./fake-backend";
import { blockRealSupabase } from "./test";

const PUBLIC_PAGES = [
  "/",
  "/about",
  "/packages",
  "/hotels",
  "/hotels/qila-ajyad",
  "/gallery",
  "/contact",
  "/umrah-rawalpindi-islamabad",
  "/privacy",
  "/guides",
  "/guides/umrah-visa-from-pakistan",
  "/guides/umrah-step-by-step",
  "/guides/umrah-packing-list",
  "/guides/umrah-with-elderly-parents",
];
/** Generous on purpose: this is how long the first compile may take, not how long a test may wait. */
const READY_TIMEOUT = 120_000;

export default async function warmUp(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error("[e2e warm-up] No baseURL in playwright.config.ts.");
  const started = Date.now();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL });
    const attempted = await blockRealSupabase(context);
    const page = await context.newPage();
    const ready = async (path: string, heading: ReturnType<typeof page.locator>) => {
      const t0 = Date.now();
      try {
        await heading.first().waitFor({ state: "visible", timeout: READY_TIMEOUT });
        await page.waitForLoadState("networkidle", { timeout: READY_TIMEOUT });
      } catch (e) {
        throw new Error(`[e2e warm-up] ${path} did not become ready: ${(e as Error).message}`);
      }
      return `${path} ${Date.now() - t0} ms`;
    };

    const timings: string[] = [];
    for (const path of PUBLIC_PAGES) {
      await page.goto(path);
      timings.push(await ready(path, page.locator("main h1, h1")));
    }
    // The signed-in admin, against the fake backend: loads the admin screens and their data code.
    await signInWithFakeBackend(page, new FakeBackend());
    await page.goto("/admin#overview");
    timings.push(await ready("/admin (signed in, fake backend)", page.locator("#admin-main h1")));

    if (attempted.length)
      throw new Error(`[e2e warm-up] requests to a real Supabase project: ${attempted.join(", ")}`);
    console.log(
      `[e2e warm-up] dev server ready in ${Date.now() - started} ms: ${timings.join("; ")}`,
    );
  } finally {
    await browser.close();
  }
}
