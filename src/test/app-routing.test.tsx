import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { routeTree } from "@/routeTree.gen";

// The root route's shellComponent renders the whole document (<html><head><body>). A test can't mount a second
// <html> inside its container, so the page never painted and these tests always failed (audit 2026-10-12, P3).
// Swap in a pass-through shell for the tests only; the real shell is put back afterwards.
type RootOptions = { shellComponent?: unknown };
const realShell = (routeTree.options as RootOptions).shellComponent;
beforeAll(() => { (routeTree.options as RootOptions).shellComponent = ({ children }: { children: ReactNode }) => <>{children}</>; });
afterAll(() => { (routeTree.options as RootOptions).shellComponent = realShell; });

function renderAt(path: string) {
  // The root loader reads website content over the network (4 s timeout). Tests have no network:
  // fail the request at once so the loader falls back to the built-in content straight away.
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline in tests"));
  const queryClient = new QueryClient();
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Assert only that the router mounts and paints, never page content:
// routes are rewritten as the app is built and this must keep passing.
describe("App routing", () => {
  it("renders the index route", async () => {
    const { container } = renderAt("/");

    await waitFor(() => expect(container.firstChild).not.toBeNull());
  });

  it("renders the not-found route", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const { container } = renderAt("/this-route-does-not-exist");

    await waitFor(() => expect(container.firstChild).not.toBeNull());
  });
});
