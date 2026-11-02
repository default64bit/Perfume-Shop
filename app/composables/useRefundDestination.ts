import { useMutation } from "@tanstack/vue-query";
import type { RefundDestinationAck } from "~~/shared/schemas/refund-destination";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";

// Untyped alias: Nitro's generated route typings are too deep to infer for this call.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export type RefundDestinationOutcome =
  | { status: "saved" }
  /** No bank refund is waiting for details any more (or the order is not the shopper's): the dialog reads the order again. */
  | { status: "changed" }
  | { status: "invalid"; fieldErrors: Record<string, string[]> }
  | { status: "failed" };

/**
 * Sends the shopper's card or IBAN (refunds spec "Refund details form") for a bank refund, or for the return of money the
 * bank kept for an ended order (`purpose` "return"; same form, same storage). The value goes in the request body only: it
 * is never kept in the query cache, a URL or the answer. The server owns every rule; this only translates its answer.
 */
export function useRefundDestination(orderId: MaybeRefOrGetter<string>, purpose: "refund" | "return" = "refund") {
  const id = toRef(orderId);
  const mutation = useMutation({
    mutationFn: (body: { kind: string; value: string; holderName: string }) => request(`/api/v1/me/orders/${id.value}/${purpose}-destination`, { method: "PUT", body, headers: { accept: "application/json" } }) as Promise<RefundDestinationAck>,
    retry: false,
  });
  async function save(body: { kind: string; value: string; holderName: string }): Promise<RefundDestinationOutcome> {
    try {
      await mutation.mutateAsync(body);
      return { status: "saved" };
    } catch (error) {
      const { status, code } = parseApiError(error);
      if (status === 404 || status === 409) return { status: "changed" };
      if (code === "validation_failed") return { status: "invalid", fieldErrors: parseFieldErrors(error) };
      return { status: "failed" };
    } finally {
      mutation.reset();
    }
  }
  return { save, saving: computed(() => mutation.isPending.value) };
}
