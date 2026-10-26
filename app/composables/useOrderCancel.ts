import { useMutation } from "@tanstack/vue-query";
import { parseApiError } from "~~/shared/utils/api-error-client";

export type CancelOutcome =
  | { status: "cancelled" }
  /** A payment is being confirmed for the order: try again in a minute. */
  | { status: "in_progress" }
  /** The order is not (or no longer) waiting for payment, or is not the shopper's: the page reads it again. */
  | { status: "not_cancellable" }
  | { status: "failed" };

/**
 * Cancel order (checkout spec "Continue payment and cancel"): asks the server to cancel the owner's pending
 * order. The server owns every rule (a payment being checked, an order that moved on); this only translates
 * its answer.
 */
export function useOrderCancel(orderId: MaybeRefOrGetter<string>) {
  const id = toRef(orderId);
  const mutation = useMutation({
    mutationFn: () => $fetch<{ status: "cancelled" }>(`/api/v1/me/orders/${id.value}/cancel`, { method: "POST", headers: { accept: "application/json" } }),
    retry: false,
  });
  async function cancel(): Promise<CancelOutcome> {
    try {
      await mutation.mutateAsync();
      return { status: "cancelled" };
    } catch (error) {
      const { status, code } = parseApiError(error);
      if (code === "payment_in_progress") return { status: "in_progress" };
      if (status === 404 || code === "order_not_cancellable") return { status: "not_cancellable" };
      return { status: "failed" };
    }
  }
  return { cancel, cancelling: computed(() => mutation.isPending.value) };
}
