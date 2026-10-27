import { useMediaQuery } from "@vueuse/core";
import { formatToman } from "~~/shared/utils/mega-menu";
import { OFFERS, offerLabels, promotedPrice } from "~/components/shop/prototype/offers-data";

/** Locale helpers for the throwaway Offers prototype. Call from setup only. */
export function useOfferLocale() {
  const { locale } = useI18n();
  const routes = useShopRoutes();
  const lang = computed(() => (locale.value === "en" ? "en" : "fa") as "fa" | "en");
  const labels = computed(() => offerLabels(lang.value));
  const text = (value: { fa: string; en: string } | null) => (value ? value[lang.value] : "");
  const amount = (value: number) => formatToman(value, lang.value);
  const href = (id: string) => `${routes.shop()}?promotion=${encodeURIComponent(id)}`;
  const digits = (value: number) => formatToman(value, lang.value);
  return { lang, labels, text, amount, href, digits, offers: OFFERS, promotedPrice };
}

/** Pause lock, hover and focus, plus reduced motion. The caller decides what "playing" looks like. */
export function useMarqueePause() {
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const locked = ref(false);
  const hovering = ref(false);
  const focused = ref(false);
  const playing = computed(() => !reduced.value && !locked.value && !hovering.value && !focused.value);

  function onFocusOut(event: FocusEvent) {
    const current = event.currentTarget;
    const next = event.relatedTarget;
    if (!(current instanceof HTMLElement)) return;
    if (next instanceof Node && current.contains(next)) return;
    focused.value = false;
  }

  function toggle() {
    locked.value = !locked.value;
  }

  return { reduced, locked, hovering, focused, playing, onFocusOut, toggle };
}
