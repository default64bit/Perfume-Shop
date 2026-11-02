import { perfumeSlugOfPath } from "~~/shared/utils/perfume-dialog";
import { usePerfumeDialogStore } from "~/stores/perfume-dialog";

// The product dialog's modal route (shop-page spec "Product dialog over the shop grid"). The token is
// minted here once per page load (client only), and the store follows the router: after every
// navigation the history entry decides whether the dialog is open. Nothing here runs on the server
// beyond the closed default, so the server and the first client render are the dedicated page.
export default defineNuxtPlugin({
  name: "perfume-dialog",
  dependsOn: ["pinia"],
  setup(nuxtApp) {
    if (!import.meta.client) return;
    const router = useRouter();
    const store = usePerfumeDialogStore();
    store.token = crypto.randomUUID();

    router.afterEach((to, from) => {
      const wasOpen = store.isOpen;
      // Only a perfume address can be a dialog; anything else (even with stale state) is a normal page.
      const onPerfume = perfumeSlugOfPath(to.path) !== null;
      store.sync(onPerfume ? window.history.state : null, (path) => router.resolve(path).matched.length > 0);
      // Another in-dialog navigation keeps the same background route, so the page does not re-render and
      // Nuxt would never end its loading phase for it: end it here.
      if (wasOpen && store.isOpen && from.fullPath !== to.fullPath) void nuxtApp.callHook("page:loading:end");
    });
  },
});
