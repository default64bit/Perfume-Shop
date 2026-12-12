import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { CheckoutQuote } from "~~/shared/schemas/checkout-quote";
import { parseApiError, parseGatewayLimits } from "~~/shared/utils/api-error-client";
import { buildQuoteRequest, type CheckoutFormState } from "~~/shared/utils/checkout-form";
import { useCartStore } from "~/stores/cart";

export const CHECKOUT_QUOTE_KEY = ["checkout-quote"] as const;
/** How long typing must pause before the quote is asked again (inferred, unapproved). */
export const QUOTE_DEBOUNCE_MS = 350;

/** Why no quote is shown: the page reads this to redirect, show a notice or offer Retry. */
export type QuoteFailure = "closed" | "cart" | "tooLarge" | "tooSmall" | "address" | "server";

const FAILURES: Record<string, QuoteFailure> = {
  checkout_unavailable: "closed",
  cart_line_unavailable: "cart",
  cart_invalid: "cart",
  gateway_amount_too_large: "tooLarge",
  order_amount_too_small: "tooSmall",
  address_not_found: "address",
};

/**
 * The one live checkout quote (checkout spec "The live quote is the confirmation"). It asks
 * `POST /api/v1/me/checkout/quote` whenever an input changes (typing is debounced; an address, the
 * checkboxes and the discount code ask at once), again when the five-minute token expires (a timer) and
 * when the window regains focus, and always shows the numbers of the latest answer; the numbers of the
 * previous answer stay on screen while the next one is on its way, flagged `stale`. It never
 * retries by itself.
 */
export function useCheckoutQuote(form: CheckoutFormState, enabled: Ref<boolean>) {
  const cart = useCartStore();
  const { locale } = useI18n();
  const queryClient = useQueryClient();
  const sessionEnded = useEndedSession();
  const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

  const payload = computed(() => buildQuoteRequest(form, cart.lines, lang.value));
  const committed = ref(payload.value);
  const keyOf = (value: unknown) => JSON.stringify(value);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const commit = () => {
    clearTimeout(timer);
    committed.value = payload.value;
  };
  const debouncing = computed(() => keyOf(payload.value) !== keyOf(committed.value));
  watch(payload, () => {
    clearTimeout(timer);
    timer = setTimeout(commit, QUOTE_DEBOUNCE_MS);
  });
  // A choice (not typing) asks at once.
  watch(
    () => [form.addressId, form.sendToOther, form.giftWrap, form.discountCode, cart.lines.length, lang.value],
    () => commit(),
  );
  // The first ask carries the form as it is now, however recently the account and addresses prefilled it.
  watch(enabled, (on) => on && commit(), { flush: "sync" });
  onBeforeUnmount(() => clearTimeout(timer));

  const queryKey = computed(() => [...CHECKOUT_QUOTE_KEY, keyOf(committed.value)] as const);
  const query = useQuery({
    queryKey,
    queryFn: () => $fetch<CheckoutQuote>("/api/v1/me/checkout/quote", { method: "POST", body: committed.value, headers: { accept: "application/json" } }),
    enabled,
    staleTime: 0,
    gcTime: 60_000,
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });

  // The token lives five minutes: ask again just as it ends, quietly.
  let expiry: ReturnType<typeof setTimeout> | undefined;
  watch(
    () => query.data.value?.expiresAt,
    (expiresAt) => {
      clearTimeout(expiry);
      if (!expiresAt) return;
      expiry = setTimeout(() => void query.refetch(), Math.max(1_000, new Date(expiresAt).getTime() - Date.now()));
    },
    { immediate: true },
  );
  onBeforeUnmount(() => clearTimeout(expiry));

  const parsed = computed(() => (query.error.value ? parseApiError(query.error.value) : null));
  const refusal = computed<QuoteFailure | null>(() => (query.isError.value && parsed.value?.code ? (FAILURES[parsed.value.code] ?? null) : null));
  const failure = computed<QuoteFailure | null>(() => {
    if (refusal.value) return refusal.value;
    if (!parsed.value || query.data.value) return null;
    return "server";
  });
  const failureLimits = computed(() => (query.error.value ? parseGatewayLimits(query.error.value) : null));
  watch(
    () => query.error.value,
    (error) => {
      if (error) sessionEnded(error);
    },
  );

  return {
    quote: computed(() => (refusal.value ? null : (query.data.value ?? null))),
    /** The request the numbers on screen were asked for (what an order is placed from). */
    payload: computed(() => committed.value),
    /** Swaps in a fresh quote the server sent with a refused submit (it was computed from this very request). */
    setQuote: (fresh: CheckoutQuote) => queryClient.setQueryData<CheckoutQuote>([...queryKey.value], fresh),
    /** The numbers on screen belong to an earlier input (or the next answer is still due). */
    stale: computed(() => debouncing.value || query.isPlaceholderData.value),
    /** Nothing to show yet: the first answer is still on its way. */
    loading: computed(() => !query.data.value && (query.isPending.value || query.isFetching.value) && !query.error.value),
    fetching: computed(() => query.isFetching.value),
    failure,
    failureLimits,
    retry: () => {
      commit();
      return query.refetch();
    },
    commit,
    reset: () => queryClient.removeQueries({ queryKey: CHECKOUT_QUOTE_KEY }),
  };
}
