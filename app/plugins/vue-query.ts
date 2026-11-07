import { MutationCache, QueryCache, QueryClient, VueQueryPlugin, dehydrate, hydrate, type DehydratedState } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import { AUTH_SESSION_KEY } from "~/composables/useAuthSession";
import { useAdminSessionStore } from "~/stores/admin-session";
import { handleAdminFailure } from "~/utils/admin-failure";
import { shouldRetryRequest } from "~~/shared/utils/admin-errors";

export default defineNuxtPlugin((nuxtApp) => {
  // Create this inside the Nuxt plugin invocation so SSR requests do not share a cache.
  // Admin API failures are handled once, here, for every query and mutation (admin-shell spec).
  const react = (kind: "query" | "mutation") => (error: unknown) =>
    handleAdminFailure(error, kind, {
      endSession: () => nuxtApp.runWithContext(() => useAdminSessionStore().end()),
      invalidateSession: () => queryClient.invalidateQueries({ queryKey: AUTH_SESSION_KEY }),
      toastForbidden: () => toast.error(nuxtApp.$i18n.t("admin.shell.forbiddenToast")),
    });
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: react("query") }),
    mutationCache: new MutationCache({ onError: react("mutation") }),
    // No polling or focus refetch by default (only nav-counts polls, see useAdminNavCounts), and no automatic retry of a client error such as a 401.
    defaultOptions: { queries: { retry: shouldRetryRequest, refetchOnWindowFocus: false }, mutations: { retry: false } },
  });

  nuxtApp.vueApp.use(VueQueryPlugin, { queryClient });

  // Queries that ran during SSR (the session on private pages) travel in the payload. Shared-cached
  // pages never run the session query on the server, so nothing about a visitor is embedded in them.
  if (import.meta.server) {
    nuxtApp.hooks.hook("app:rendered", () => {
      nuxtApp.payload.vueQueryState = dehydrate(queryClient);
    });
  } else if (nuxtApp.payload.vueQueryState) {
    hydrate(queryClient, nuxtApp.payload.vueQueryState as DehydratedState);
  }

  return {
    provide: { queryClient },
  };
});
