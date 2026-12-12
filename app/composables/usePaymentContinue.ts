import { useMutation } from "@tanstack/vue-query";
import { parseApiError } from "~~/shared/utils/api-error-client";

export type ContinueOutcome =
  /** Sent to the bank. */
  | { status: "started" }
  /** The order cannot be paid any more (ended, past its time, no redirect left, a payment in flight): the page re-reads it. */
  | { status: "not_payable" }
  /** The gateway could not start the payment: nothing was charged and no redirect was used. */
  | { status: "start_failed" }
  | { status: "unavailable" }
  | { status: "failed" };

/**
 * Continue payment (checkout spec "Continue payment and cancel"): asks the server for another redirect of
 * the owner's pending order and sends the browser to the bank. The server owns every rule; this only
 * translates its answer.
 */
export function usePaymentContinue(orderId: MaybeRefOrGetter<string>) {
  const id = toRef(orderId);
  const mutation = useMutation({
    mutationFn: () => $fetch<{ redirectUrl: string }>(`/api/v1/me/orders/${id.value}/payment/redirect`, { method: "POST", headers: { accept: "application/json" } }),
    retry: false,
  });
  async function start(): Promise<ContinueOutcome> {
    try {
      const { redirectUrl } = await mutation.mutateAsync();
      await navigateTo(redirectUrl, { external: true });
      return { status: "started" };
    } catch (error) {
      const { status, code } = parseApiError(error);
      if (status === 409 || status === 404 || code === "order_not_payable" || code === "order_redirect_limit") return { status: "not_payable" };
      if (code === "payment_unavailable") return { status: "unavailable" };
      if (code === "payment_start_failed") return { status: "start_failed" };
      return { status: "failed" };
    }
  }
  return { start, starting: computed(() => mutation.isPending.value) };
}
