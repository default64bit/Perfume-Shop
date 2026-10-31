import { useMutation } from "@tanstack/vue-query";
import type { InjectionKey } from "vue";
import type { CheckoutOrderRequest, OrderCreatedResponse } from "~~/shared/schemas/checkout-order";
import type { CheckoutQuote } from "~~/shared/schemas/checkout-quote";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { staleNotice, type StaleNotice } from "~~/shared/utils/checkout-notice";
import { formatPhoneForDisplay } from "~~/shared/utils/locale-digits";
import { initialAddressId, type CheckoutFormState } from "~~/shared/utils/checkout-form";
import { formatToman } from "~~/shared/utils/mega-menu";
import { useCartStore } from "~/stores/cart";

type FieldKey = "givenName" | "familyName" | "telephone" | "addressId" | "recipient.givenName" | "recipient.familyName" | "recipient.phone";

const MESSAGE_KEY: Record<string, string> = { required: "required", too_long: "tooLong", control_characters: "controlCharacters", invalid: "invalid", invalid_phone: "invalidPhone" };
const DISCOUNT_MESSAGE: Record<string, string> = {
  discount_invalid: "invalid",
  discount_not_started: "notStarted",
  discount_ended: "ended",
  discount_no_eligible_items: "noEligibleItems",
  discount_below_minimum: "belowMinimum",
  discount_used_up: "usedUp",
  discount_already_used: "alreadyUsed",
};

/**
 * Everything the checkout page's cards share (checkout spec "Checkout page"): the form, the account and
 * the saved addresses, the one live quote, which errors may show yet, and the discount code's apply,
 * reject and remove cycle with the motion triggers and live announcements that go with it. The page
 * provides it once; the cards read it.
 */
export function createCheckoutContext() {
  const { t, locale } = useI18n();
  const cart = useCartStore();
  const account = useAccount();
  const addresses = useAddresses();
  const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

  const form = reactive<CheckoutFormState>({
    givenName: "",
    familyName: "",
    telephone: "",
    sendToOther: false,
    recipient: { givenName: "", familyName: "", phone: "" },
    addressId: null,
    giftWrap: false,
    discountCode: null,
  });

  // Names come from the account until the shopper edits them; they are saved to the account only at order creation.
  const namesEdited = ref(false);
  watch(
    () => account.account.value,
    (value) => {
      if (!value || namesEdited.value) return;
      form.givenName = value.givenName ?? "";
      form.familyName = value.familyName ?? "";
    },
    { immediate: true },
  );
  const phoneText = computed(() => (account.account.value ? formatPhoneForDisplay(account.account.value.phone, lang.value) : ""));

  // The default address is preselected; a choice the shopper made (or an address added) is never overridden.
  const addressChosen = ref(false);
  const selectedAddress = computed(() => addresses.items.value.find((address) => address.id === form.addressId) ?? null);
  watch(
    () => [addresses.hasData.value, addresses.items.value] as const,
    ([loaded, items]) => {
      if (!loaded) return;
      if (form.addressId && !items.some((address) => address.id === form.addressId)) form.addressId = null;
      if (!form.addressId && !addressChosen.value) form.addressId = initialAddressId(items);
    },
    { immediate: true, deep: true },
  );
  function chooseAddress(id: string) {
    addressChosen.value = true;
    form.addressId = id;
  }
  /** The chosen address no longer exists (the quote said so): refresh the list and ask for a new choice. */
  async function dropAddress() {
    form.addressId = null;
    addressChosen.value = true;
    await addresses.retry();
  }

  // The recipient's phone starts as the chosen address's and follows it until the shopper types one.
  const recipientPhoneEdited = ref(false);
  watch(
    () => [form.sendToOther, selectedAddress.value?.recipientPhone] as const,
    ([checked, phone]) => {
      if (checked && !recipientPhoneEdited.value && phone) form.recipient.phone = formatPhoneForDisplay(phone, lang.value);
    },
    { immediate: true },
  );

  // The first quote waits until the form holds the account's names and the default address, so it is
  // asked once, with them, rather than empty and then again.
  const prefilled = ref(false);
  watch(
    () => [account.account.value, addresses.hasData.value] as const,
    ([value, loaded]) => {
      if (prefilled.value || !value || !loaded) return;
      form.givenName = value.givenName ?? "";
      form.familyName = value.familyName ?? "";
      if (!form.addressId && !addressChosen.value) form.addressId = initialAddressId(addresses.items.value);
      prefilled.value = true;
    },
    { immediate: true, flush: "sync" },
  );
  const ready = ref(false);
  onMounted(() => {
    if (!cart.hydrated) cart.hydrate();
    ready.value = true;
  });
  const enabled = computed(() => ready.value && cart.lines.length > 0 && prefilled.value);
  const quoteApi = useCheckoutQuote(form, enabled);
  const quote = quoteApi.quote;

  // Errors show for a field once it has been left, or for all of them after Continue was pressed.
  const touched = reactive<Record<string, boolean>>({});
  const attempted = ref(false);
  const touch = (field: FieldKey) => (touched[field] = true);
  function fieldError(field: FieldKey): string | undefined {
    if (!attempted.value && !touched[field]) return undefined;
    const key = quote.value?.fieldErrors[field]?.[0];
    if (!key) return undefined;
    if (field === "addressId") return t("checkout.address.required");
    return t(`checkout.errors.${MESSAGE_KEY[key] ?? "invalid"}`);
  }
  const FOCUS_ORDER: [FieldKey, string][] = [
    ["givenName", "checkout-given-name"],
    ["familyName", "checkout-family-name"],
    ["telephone", "checkout-telephone"],
    ["recipient.givenName", "checkout-recipient-given-name"],
    ["recipient.familyName", "checkout-recipient-family-name"],
    ["recipient.phone", "checkout-recipient-phone"],
    ["addressId", "checkout-address-group"],
  ];

  // The discount code: Apply asks the server at once; the answer either pops a chip in or shakes the field.
  const codeInput = ref("");
  const applying = ref(false);
  const popKey = ref(0);
  const shakeKey = ref(0);
  const flashKey = ref(0);
  const announcement = ref("");
  /** While any line is on promotion the page says so: those lines are excluded from discount codes. */
  const anyPromoted = computed(() => (quote.value?.lines ?? []).some((line) => line.promotion !== null));
  const appliedDiscount = computed(() => (form.discountCode && !quoteApi.stale.value ? (quote.value?.discount ?? null) : null));
  const codeError = computed(() => {
    const error = form.discountCode && !quoteApi.stale.value ? quote.value?.discountError : null;
    if (!error) return null;
    const message = t(`checkout.discount.errors.${DISCOUNT_MESSAGE[error.code] ?? "invalid"}`, { price: formatToman(error.minSubtotalToman ?? 0, lang.value) });
    return { code: error.code, message };
  });
  function onCodeInput(value: string) {
    codeInput.value = value;
    // Editing a rejected code starts again: the quote is asked without it.
    if (form.discountCode && value.trim() !== form.discountCode) form.discountCode = null;
  }
  function applyCode() {
    const code = codeInput.value.trim();
    if (!code || applying.value) return;
    applying.value = true;
    form.discountCode = code;
    quoteApi.commit();
  }
  function removeCode() {
    form.discountCode = null;
    codeInput.value = "";
    announcement.value = t("checkout.discount.removed");
  }
  watch(
    () => [quote.value, quoteApi.stale.value, quoteApi.fetching.value] as const,
    ([latest, stale, fetching]) => {
      if (!applying.value || stale || fetching || !latest) return;
      applying.value = false;
      if (latest.discount) {
        popKey.value += 1;
        flashKey.value += 1;
        announcement.value = t("checkout.discount.appliedAnnouncement", { price: formatToman(latest.payableTotalToman, lang.value) });
      } else if (codeError.value) {
        shakeKey.value += 1;
        announcement.value = codeError.value.message;
      }
    },
  );
  // A failed ask (not a rejected code) ends the Apply wait too.
  watch(
    () => quoteApi.failure.value,
    (failure) => {
      if (failure) applying.value = false;
    },
  );

  const giftWrapAvailable = computed(() => quote.value?.giftWrap.feeToman != null);
  // Gift wrap that stopped being offered (its fee was cleared) cannot stay ticked.
  watch(giftWrapAvailable, (available) => {
    if (quote.value && !available) form.giftWrap = false;
  });

  // Placing the order: the press confirms the total on screen, so the quote's token goes with the same
  // inputs it was asked for. A refused press brings a fresh quote: its numbers replace the old ones with a
  // notice, and nothing is ever resubmitted by itself.
  const routes = useShopRoutes();
  const sessionEnded = useEndedSession();
  const submitting = ref(false);
  /** The order exists: the cart is empty because it was ordered, not because there was nothing to order. */
  const placed = ref(false);
  const notice = ref<StaleNotice | null>(null);
  const submitError = ref<"openLimit" | "rateLimited" | "failed" | null>(null);
  const placeOrder = useMutation({
    mutationFn: (body: CheckoutOrderRequest) => $fetch<OrderCreatedResponse>("/api/v1/me/orders", { method: "POST", body, headers: { accept: "application/json" } }),
    retry: false,
  });
  // A different input makes the notice and the error stale.
  watch(
    () => JSON.stringify(quoteApi.payload.value),
    () => {
      if (!submitting.value) {
        notice.value = null;
        submitError.value = null;
      }
    },
  );

  async function submit() {
    attempted.value = true;
    const errors = quote.value?.fieldErrors ?? {};
    const first = FOCUS_ORDER.find(([field]) => errors[field]);
    if (first) {
      await nextTick();
      document.getElementById(first[1])?.focus();
      return;
    }
    const shown = quote.value;
    if (!shown?.token || quoteApi.stale.value || submitting.value) return;
    submitting.value = true;
    notice.value = null;
    submitError.value = null;
    const body: CheckoutOrderRequest = { ...quoteApi.payload.value, token: shown.token };
    try {
      const order = await placeOrder.mutateAsync(body);
      // Exactly the ordered lines leave the cart; the new order owns that purchase from here.
      placed.value = true;
      cart.removeMany(body.lines.map((line) => ({ perfumeId: line.perfumeId, sizeMl: line.sizeMl })));
      quoteApi.reset();
      // Owing the bank: the gateway's hosted page. Otherwise (paid from the wallet, a payment that could not
      // start, a replay) the result page says exactly where the order stands.
      if (order.redirectUrl) await navigateTo(order.redirectUrl, { external: true });
      else await navigateTo(routes.checkoutResult(order.orderId));
    } catch (error) {
      await onSubmitError(error, shown);
    } finally {
      submitting.value = false;
    }
  }

  async function onSubmitError(error: unknown, shown: CheckoutQuote) {
    if (sessionEnded(error)) return;
    const { code, status } = parseApiError(error);
    const fresh = (error as { data?: { data?: { current?: CheckoutQuote } } })?.data?.data?.current;
    if ((code === "quote_stale" || code === "quote_expired") && fresh) {
      notice.value = staleNotice(shown, fresh, code);
      quoteApi.setQuote(fresh);
      return;
    }
    if (code === "cart_line_unavailable" || code === "cart_invalid") return void (await navigateTo(routes.cart(), { replace: true }));
    if (code === "order_open_limit") submitError.value = "openLimit";
    else if (status === 429) submitError.value = "rateLimited";
    else if (status === 400 || code === "checkout_unavailable" || code === "gateway_amount_too_large" || code === "order_amount_too_small" || code === "address_not_found") {
      // The server sees something the page does not: ask again and let the answer show it.
      await quoteApi.retry();
    } else submitError.value = "failed";
  }

  return {
    form,
    account,
    addresses,
    phoneText,
    selectedAddress,
    chooseAddress,
    dropAddress,
    namesEdited,
    recipientPhoneEdited,
    ready,
    quoteApi,
    quote,
    touch,
    fieldError,
    attempted,
    codeInput,
    applying,
    anyPromoted,
    appliedDiscount,
    codeError,
    onCodeInput,
    applyCode,
    removeCode,
    popKey,
    shakeKey,
    flashKey,
    announcement,
    giftWrapAvailable,
    submitting,
    placed,
    notice,
    submitError,
    submit,
  };
}

export type CheckoutContext = ReturnType<typeof createCheckoutContext>;
export const CHECKOUT_CONTEXT: InjectionKey<CheckoutContext> = Symbol("checkout-context");

export function useCheckoutContext(): CheckoutContext {
  const context = inject(CHECKOUT_CONTEXT);
  if (!context) throw new Error("useCheckoutContext needs the checkout page");
  return context;
}
