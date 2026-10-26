import { useMediaQuery } from "@vueuse/core";
import type { CarouselProps, UnwrapRefCarouselApi } from "~/components/ui/carousel/interface";

/**
 * Options of the profile pill carousel (profile spec "Profile shell and section navigation"):
 * free drag, direction following the locale, pills centred when there is room to centre them.
 */
export function pillCarouselOptions(direction: "ltr" | "rtl"): NonNullable<CarouselProps["opts"]> {
  return { dragFree: true, containScroll: "trimSnaps", align: "center", direction };
}

/**
 * Keeps the active pill in view: jumped to once the carousel is ready (load) and scrolled to when
 * the active index changes (route change); jumped instead of animated under reduced motion.
 * In RTL the arrow keys are swapped for the shared carousel. `activeIndex` is -1 when no pill is active, which leaves the row where it is.
 */
export function useActivePillScroll(activeIndex: Ref<number>, direction: "ltr" | "rtl" = "ltr") {
  const api = shallowRef<UnwrapRefCarouselApi>();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const scrollToActive = (instant: boolean) => {
    if (api.value && activeIndex.value >= 0) api.value.scrollTo(activeIndex.value, instant || reducedMotion.value);
  };
  watch(activeIndex, () => scrollToActive(false));

  // The shared carousel primitive maps ArrowLeft to "previous" in every direction; in RTL the inline
  // order is mirrored, so swap the keys before they reach it (same fix as the landing hero).
  function onKeydownCapture(event: KeyboardEvent) {
    if (direction !== "rtl" || !api.value || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "ArrowLeft") api.value.scrollNext();
    else api.value.scrollPrev();
  }

  return {
    onKeydownCapture,
    onInit(next: UnwrapRefCarouselApi) {
      api.value = next;
      scrollToActive(true);
    },
  };
}
