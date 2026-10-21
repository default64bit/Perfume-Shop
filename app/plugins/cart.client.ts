import { useCartStore } from "~/stores/cart";

// The cart hydrates after the app has mounted (never into server HTML) and follows other tabs.
export default defineNuxtPlugin((nuxtApp) => {
  const cart = useCartStore(nuxtApp.$pinia);
  nuxtApp.hook("app:mounted", () => cart.hydrate());
  window.addEventListener("storage", (event) => cart.onStorage({ key: event.key, newValue: event.newValue }));
});
