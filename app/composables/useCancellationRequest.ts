import { useMutation } from "@tanstack/vue-query";
import type { CancellationRequestBody } from "~~/shared/schemas/cancellation-requests";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";

// Untyped alias: Nitro's generated route typings are too deep to infer for this call.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export type CancellationRequestOutcome =
  | { status: "sent" }
  /** The order is not (or no longer) cancellable, a request is open, or the limit is reached: the dialog reads the order again. */
  | { status: "changed" }
  | { status: "invalid"; fieldErrors: Record<string, string[]> }
  | { status: "failed" };

/**
 * Sends the shopper's cancellation request (profile spec "Cancellation request from the dialog"). The server
 * owns every rule; this only translates its answer. There is no withdraw and no automatic retry.
 */
export function useCancellationRequest(orderId: MaybeRefOrGetter<string>) {
  const id = toRef(orderId);
  const mutation = useMutation({
    mutationFn: (body: CancellationRequestBody) => request(`/api/v1/me/orders/${id.value}/cancellation-request`, { method: "POST", body, headers: { accept: "application/json" } }),
    retry: false,
  });
  async function send(body: CancellationRequestBody): Promise<CancellationRequestOutcome> {
    try {
      await mutation.mutateAsync(body);
      return { status: "sent" };
    } catch (error) {
      const { status, code } = parseApiError(error);
      if (status === 404 || status === 409) return { status: "changed" };
      if (code === "validation_failed") return { status: "invalid", fieldErrors: parseFieldErrors(error) };
      return { status: "failed" };
    }
  }
  return { send, sending: computed(() => mutation.isPending.value) };
}
