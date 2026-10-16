import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

export default defineNuxtPlugin((nuxtApp) => {
  // Create this inside the Nuxt plugin invocation so SSR requests do not share a cache.
  const queryClient = new QueryClient();

  nuxtApp.vueApp.use(VueQueryPlugin, { queryClient });

  return {
    provide: { queryClient },
  };
});
