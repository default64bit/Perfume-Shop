import { badgeValue } from "~~/shared/utils/cart";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { useCartMotionStore } from "~/stores/cart-motion";
import { useCartStore } from "~/stores/cart";

/**
 * The cart counter for a trigger (header icon or phone tab): the badge text (hidden at 0, "99+" above
 * 99, locale digits) and the polite announcement "Cart: N bottles". The announcement is set only when
 * the count changes after the cart has loaded, never on page load. `override` lets a host pass a count.
 */
export function useCartBadge(override?: () => number | undefined) {
  const { t, locale } = useI18n();
  const cart = useCartStore();
  const motion = useCartMotionStore();
  // The cart loads after this trigger has mounted (never into server HTML); the plugin does the same
  // on `app:mounted`, and whichever comes first wins.
  onMounted(() => {
    if (!cart.hydrated) cart.hydrate();
  });
  const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
  // The counter follows the flights that have landed: bottles still in the air are not counted yet.
  const total = computed(() => override?.() ?? Math.max(0, cart.totalBottles - motion.inflight));
  const announcement = ref("");
  watch(
    () => (override?.() !== undefined || cart.hydrated ? total.value : null),
    (now, before) => {
      if (now === null || before === null || before === undefined || now === before) return;
      announcement.value = t("cart.counter", { count: toLocaleDigits(String(now), lang.value) }, now);
    },
  );
  const badge = computed(() => badgeValue(total.value));
  const badgeText = computed(() => (badge.value ? `${toLocaleDigits(String(badge.value.count), lang.value)}${badge.value.capped ? "+" : ""}` : ""));
  return { total, badge, badgeText, announcement };
}
