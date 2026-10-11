/**
 * `test` for every browser test: the standard Playwright test plus an automatic guard that blocks any request to
 * a real Supabase project (*.supabase.co) from the page or its pop-ups, and fails the test if one was attempted.
 * Together with the fake VITE_SUPABASE_URL (e2e/fake-env.ts) this keeps the suite away from the live database.
 */
import { test as base, expect, type BrowserContext } from "@playwright/test";

export const isRealSupabase = (url: string) => {
  try {
    return new URL(url).hostname.endsWith(".supabase.co");
  } catch {
    return false;
  }
};

/** Block every request to a real Supabase project in this browser context; returns the list of attempts. */
export async function blockRealSupabase(context: BrowserContext): Promise<string[]> {
  const attempted: string[] = [];
  context.on("request", (r) => {
    if (isRealSupabase(r.url())) attempted.push(`${r.method()} ${r.url()}`);
  });
  await context.route(/^https:\/\/[^/]+\.supabase\.co\//, (route) =>
    route.abort("blockedbyclient"),
  );
  return attempted;
}

export const test = base.extend<{ liveGuard: void }>({
  liveGuard: [
    async ({ context }, use) => {
      const attempted = await blockRealSupabase(context);
      await use();
      expect(attempted, "requests to a real Supabase project (must be none)").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
