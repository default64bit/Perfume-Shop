import { useDocumentVisibility, useIntervalFn, useMediaQuery } from "@vueuse/core";

export interface CarouselAutoplayOptions {
  /** Moves the carousel one slide forward. */
  advance: () => void;
  /** True once the carousel has hydrated and has more slides than fit; autoplay never runs before. */
  active: Ref<boolean>;
  intervalMs?: number;
}

/**
 * Autoplay rules for the landing hero (landing spec): a fixed step; paused by hover, focus inside,
 * touch and a hidden tab; never run under reduced motion; stopped and resumed by the user's
 * Pause/Play control. `live` is the live-region politeness: slide changes are announced only while
 * autoplay is off for good (user paused or reduced motion), never during automatic rotation.
 */
export function useCarouselAutoplay({ advance, active, intervalMs = 4000 }: CarouselAutoplayOptions) {
  const userPaused = ref(false);
  const hovered = ref(false);
  const focused = ref(false);
  const touching = ref(false);
  const visibility = useDocumentVisibility();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const canAutoplay = computed(() => active.value && !reducedMotion.value);
  const running = computed(
    () =>
      canAutoplay.value &&
      !userPaused.value &&
      !hovered.value &&
      !focused.value &&
      !touching.value &&
      visibility.value !== "hidden",
  );
  const live = computed<"off" | "polite">(() => (userPaused.value || reducedMotion.value ? "polite" : "off"));

  const timer = useIntervalFn(advance, intervalMs, { immediate: false });
  watch(
    running,
    (isRunning) => {
      timer.pause();
      if (isRunning) timer.resume();
    },
    { immediate: true },
  );

  const handlers = {
    onPointerEnter: () => (hovered.value = true),
    onPointerLeave: () => (hovered.value = false),
    onFocusIn: () => (focused.value = true),
    onFocusOut: (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (!next || !(event.currentTarget as Node | null)?.contains(next)) focused.value = false;
    },
    onTouchStart: () => (touching.value = true),
    onTouchEnd: () => (touching.value = false),
  };

  return { userPaused, toggle: () => (userPaused.value = !userPaused.value), running, canAutoplay, live, handlers };
}
