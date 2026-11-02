// `v-hydrated` marks an element once the app has mounted it on the client (`data-section-hydrated`). The server
// HTML never carries the attribute, so it cannot cause a hydration mismatch. End-to-end tests wait for it on the
// lazily hydrated landing sections: Vue leaves no other trace of a hydrated element in a production build.
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.directive("hydrated", {
    mounted: (el: HTMLElement) => el.setAttribute("data-section-hydrated", "true"),
    getSSRProps: () => ({}),
  });
});
