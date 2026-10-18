import { QueryClient, VueQueryPlugin, dehydrate, hydrate, type DehydratedState } from "@tanstack/vue-query";

export default defineNuxtPlugin((nuxtApp) => {
  // Create this inside the Nuxt plugin invocation so SSR requests do not share a cache.
  const queryClient = new QueryClient();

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
