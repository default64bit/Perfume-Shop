import { useQuery, useQueryClient } from "@tanstack/vue-query";
import type { TopupCreatedResponse, TopupOutcome, TopupRedirectResponse, TopupResultResponse } from "~~/shared/schemas/topup";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import type { AmountError } from "~~/shared/utils/topup-amount";
import { WALLET_KEY, WALLET_TRANSACTIONS_KEY } from "./useWallet";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export type TopupStartOutcome =
  | { status: "started"; redirectUrl: string }
  /** The server refused the amount (the client checks first, so this is a limits change or a race). */
  | { status: "invalid"; error: AmountError }
  /** The user already has the most open top-ups allowed (409). */
  | { status: "open_limit" }
  | { status: "rate_limited"; retryAfterSeconds: number | null }
  /** The gateway could not start the payment: nothing was charged. */
  | { status: "start_failed" }
  | { status: "unauthenticated" }
  | { status: "network" }
  | { status: "failed" };

export type TopupContinueOutcome =
  | { status: "started"; redirectUrl: string }
  /** The top-up is over, belongs to nobody, or has no redirect left: the wallet is refreshed. */
  | { status: "not_open" }
  | { status: "start_failed" }
  | { status: "unavailable" }
  | { status: "unauthenticated" }
  | { status: "network" }
  | { status: "failed" };

/**
 * Starting and continuing wallet top-ups (wallet spec "The top-up lifecycle"). The server owns every
 * rule; these calls only translate its answers. A start returns the gateway address to navigate to;
 * a `401` ends the session in the cache and reopens sign-in; failures come back as an outcome for the
 * caller to show inline.
 */
export function useTopupActions() {
  const { locale } = useI18n();
  const queryClient = useQueryClient();
  const sessionEnded = useEndedSession();

  const refreshWallet = () => queryClient.invalidateQueries({ queryKey: WALLET_KEY });

  async function start(amountToman: number): Promise<TopupStartOutcome> {
    try {
      const created = (await request("/api/v1/me/wallet/topups", { method: "POST", body: { amountToman, locale: locale.value === "en" ? "en" : "fa" } })) as TopupCreatedResponse;
      return { status: "started", redirectUrl: created.redirectUrl };
    } catch (error) {
      if (sessionEnded(error)) return { status: "unauthenticated" };
      const parsed = parseApiError(error);
      if (parsed.network) return { status: "network" };
      if (parsed.status === 400) {
        const code = parseFieldErrors(error).amountToman?.[0];
        if (code === "too_small" || code === "too_large") void refreshWallet();
        return { status: "invalid", error: code === "too_small" ? "too_small" : code === "too_large" ? "too_large" : "required" };
      }
      if (parsed.code === "topup_open_limit") {
        void refreshWallet();
        return { status: "open_limit" };
      }
      if (parsed.status === 429) return { status: "rate_limited", retryAfterSeconds: parsed.retryAfter };
      if (parsed.code === "payment_start_failed" || parsed.code === "payment_unavailable") return { status: "start_failed" };
      return { status: "failed" };
    }
  }

  async function continuePayment(id: string): Promise<TopupContinueOutcome> {
    try {
      const next = (await request(`/api/v1/me/wallet/topups/${id}/redirect`, { method: "POST" })) as TopupRedirectResponse;
      return { status: "started", redirectUrl: next.redirectUrl };
    } catch (error) {
      if (sessionEnded(error)) return { status: "unauthenticated" };
      const parsed = parseApiError(error);
      if (parsed.network) return { status: "network" };
      if (parsed.status === 404 || parsed.code === "topup_not_open" || parsed.code === "topup_redirect_limit") {
        void refreshWallet();
        return { status: "not_open" };
      }
      if (parsed.code === "payment_unavailable") return { status: "unavailable" };
      if (parsed.code === "payment_start_failed") return { status: "start_failed" };
      return { status: "failed" };
    }
  }

  return { start, continuePayment };
}

/** What the wallet page shows once after the bank returns. */
export type TopupNotice = { outcome: TopupOutcome; amountToman: number } | { outcome: "unavailable"; amountToman: null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The return from the gateway (`/profile/wallet?topup=<id>`): once the page is on the client it asks
 * the server how that top-up ended, shows the answer once, takes the parameter out of the address
 * (so a refresh shows nothing) and refreshes the balance and history. The browser's return proves
 * nothing, so nothing here is derived from the query beyond the id to ask about.
 */
export function useTopupReturn() {
  const route = useRoute();
  const router = useRouter();
  const queryClient = useQueryClient();
  const sessionEnded = useEndedSession();

  const notice = ref<TopupNotice | null>(null);
  const asking = ref<string | null>(null);

  const result = useQuery({
    queryKey: computed(() => ["wallet", "topup-result", asking.value] as const),
    queryFn: () => request(`/api/v1/me/wallet/topups/${asking.value}`, { headers: { accept: "application/json" } }) as Promise<TopupResultResponse>,
    enabled: computed(() => asking.value !== null),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  function refreshBalances() {
    void queryClient.invalidateQueries({ queryKey: WALLET_KEY });
    void queryClient.invalidateQueries({ queryKey: WALLET_TRANSACTIONS_KEY });
  }

  onMounted(() => {
    const raw = route.query.topup;
    if (raw === undefined) return;
    const id = typeof raw === "string" && UUID.test(raw) ? raw : null;
    // The parameter goes at once, so a refresh or a shared link never repeats the message.
    const { topup: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
    if (id) asking.value = id;
  });

  watch(
    () => [result.data.value, result.error.value] as const,
    ([data, error]) => {
      if (data) {
        notice.value = { outcome: data.outcome, amountToman: data.amountToman };
        asking.value = null;
        refreshBalances();
      } else if (error) {
        asking.value = null;
        if (sessionEnded(error)) return;
        // Not the shopper's top-up (404): nothing to say. Anything else: say the check failed.
        if (parseApiError(error).status !== 404) notice.value = { outcome: "unavailable", amountToman: null };
        refreshBalances();
      }
    },
  );

  return { notice, dismiss: () => void (notice.value = null) };
}
