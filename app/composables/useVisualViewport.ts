import { createSharedComposable, useEventListener } from "@vueuse/core";

/**
 * The part of the page the user can actually see: on phones it shrinks while the on-screen keyboard is
 * up (unlike `dvh`), and `offsetTop` is how far the browser scrolled it to keep a focused field in view.
 * Zero on the server; falls back to the window where `visualViewport` is missing. Only read it in
 * client-only state, never in markup the server renders.
 */
export const useVisualViewport = createSharedComposable(() => {
  const height = ref(0);
  const offsetTop = ref(0);
  if (import.meta.client) {
    const viewport = window.visualViewport;
    const sync = () => {
      height.value = viewport?.height ?? window.innerHeight;
      offsetTop.value = viewport?.offsetTop ?? 0;
    };
    sync();
    if (viewport) {
      useEventListener(viewport, "resize", sync, { passive: true });
      useEventListener(viewport, "scroll", sync, { passive: true });
    } else {
      useEventListener(window, "resize", sync, { passive: true });
    }
  }
  return { height: readonly(height), offsetTop: readonly(offsetTop) };
});
