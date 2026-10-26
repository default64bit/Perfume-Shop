import { checkoutGate, freeDeliveryHint } from "~~/shared/utils/cart-summary";
import { useCartStore } from "~/stores/cart";

/**
 * The cart's way to checkout (checkout spec "Cart page"): the gate (closed ordering, unpurchasable
 * lines), the free-delivery hint and the Checkout action. A signed-in shopper goes to `/checkout`; a
 * guest gets the shared sign-in dialog with the `checkout` intent. Neither touches the cart.
 */
export function useCartCheckout() {
  const route = useRoute();
  const cart = useCartStore();
  const { rows, subtotal, hasUnpurchasable, check } = useCartRows();
  const checkout = useCheckoutSettings();
  const session = useAuthSession();
  const dialog = useSignInDialog();
  const routes = useShopRoutes();

  const gate = computed(() => checkoutGate({ settings: checkout.state.value, hasUnpurchasable: hasUnpurchasable.value, checking: check.pending.value }));
  const hint = computed(() => freeDeliveryHint(subtotal.value, checkout.settings.value?.freeDeliveryThresholdToman ?? null));
  // A session still loading or unreadable leaves Checkout waiting rather than guessing who is pressing it.
  const sessionKnown = computed(() => ["guest", "user", "admin"].includes(session.state.value));
  const disabled = computed(() => gate.value.disabled || cart.lines.length === 0 || !sessionKnown.value);

  function proceed() {
    if (disabled.value) return;
    if (session.state.value === "guest") {
      dialog.open({ intent: { kind: "checkout", payload: null, returnPath: route.fullPath } });
      return;
    }
    return navigateTo(routes.checkout());
  }

  return { rows, subtotal, hint, disabled, reason: computed(() => gate.value.reason), proceed, check };
}
