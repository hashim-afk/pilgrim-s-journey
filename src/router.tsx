import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { langOfHref, langPath, splitLang } from "./lib/site-paths";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // Urdu pages live under /ur (see src/lib/site-paths.ts). Links on an Urdu page lead to Urdu pages. Changing
    // language is a full page load, because the router remembers the link addresses it has already built.
    rewrite: {
      input: ({ url }) => {
        url.pathname = splitLang(url.pathname).path;
        return url;
      },
      output: ({ url }) => {
        url.pathname = langPath(url.pathname, langOfHref(router.latestLocation.publicHref));
        return url;
      },
    },
  });

  return router;
};
