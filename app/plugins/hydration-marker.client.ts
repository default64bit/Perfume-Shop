// Marks the document once the app has hydrated (`<html data-hydrated="true">`). The server HTML never
// carries it, so it cannot cause a hydration mismatch. End-to-end tests wait for it before they
// interact, instead of racing the hydration with timeouts.
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook("app:mounted", () => {
    document.documentElement.dataset.hydrated = "true";
  });
});
