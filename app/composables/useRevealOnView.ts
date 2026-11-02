import { useMediaQuery } from "@vueuse/core";

/**
 * First-view reveal for a block of content. The server HTML is always fully visible: the hidden
 * start state exists only once the client has armed it, and never under reduced motion, without
 * IntersectionObserver, or in a test environment that cannot observe. Returns the two states the
 * template maps to classes.
 */
export function useRevealOnView(target: Ref<HTMLElement | null>) {
  const armed = ref(false);
  const revealed = ref(false);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  let observer: IntersectionObserver | undefined;

  onMounted(() => {
    const el = target.value;
    if (!el || reducedMotion.value || typeof IntersectionObserver === "undefined") return;
    armed.value = true;
    observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        revealed.value = true;
        observer?.disconnect();
      },
      { threshold: 0.15 },
    );
    observer.observe(el);
  });
  onBeforeUnmount(() => observer?.disconnect());

  return { armed, revealed };
}
