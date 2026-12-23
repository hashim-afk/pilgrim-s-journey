import { expect, test } from "./test";

// Performance (2026-10-21): public pages only need the Supabase address and key (src/lib/supabase-config.ts), not
// the Supabase client library (src/lib/supabase.ts and @supabase/supabase-js, ~225 KB minified). This guards against
// an import bringing the client back into every public page. The contact page, which saves enquiries with the
// client, is the control that shows the check can see the client being loaded.
// Against the dev server, where every module is its own request. No backend is needed: nothing is saved.

const CLIENT = [
  /\/src\/lib\/supabase\.ts(\?|$)/,
  /\/node_modules\/\.vite\/deps\/@supabase_supabase-js\.js/,
];
const isClient = (url: string) => {
  const u = new URL(url);
  return CLIENT.some((re) => re.test(u.pathname + u.search));
};

/**
 * Every client-library request made while `path` loads. "Loaded" means the page's own route module was requested
 * (so its code, and whatever it imports, is on the way) and the network then went quiet; "network idle" alone can
 * come before the browser has even asked for the page's code on a busy machine, which would make the check vacuous.
 */
async function clientRequests(
  page: import("@playwright/test").Page,
  path: string,
  routeFile: string,
) {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (isClient(r.url())) seen.push(new URL(r.url()).pathname);
  });
  const routeModule = page.waitForRequest(
    (r) => new URL(r.url()).pathname === `/src/routes/${routeFile}`,
  );
  await page.goto(path);
  await routeModule;
  await page.waitForLoadState("networkidle");
  return seen;
}

for (const [path, routeFile] of [
  ["/", "index.tsx"],
  ["/about", "about.tsx"],
  ["/packages", "packages.tsx"],
  ["/hotels", "hotels.index.tsx"],
  ["/hotels/qila-ajyad", "hotels.$slug.tsx"],
  ["/gallery", "gallery.tsx"],
  ["/guides", "guides.index.tsx"],
  ["/guides/umrah-packing-list", "guides.umrah-packing-list.tsx"],
] as const) {
  test(`${path} doesn't download the Supabase client library`, async ({ page }) => {
    expect(await clientRequests(page, path, routeFile)).toEqual([]);
  });
}

test("control: the contact page does download it (it saves enquiries with it)", async ({
  page,
}) => {
  expect((await clientRequests(page, "/contact", "contact.tsx")).length).toBeGreaterThan(0);
});
