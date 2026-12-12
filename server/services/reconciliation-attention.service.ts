import type { Tx } from "../database/types";
import { isNeedsReview, type ReconciliationReason } from "../../shared/schemas/admin-reconciliation";
import { recordNotificationEvent } from "./notification-events.service";

/**
 * A case that just opened (or was upgraded to a more serious reason) raises the `reconciliation.needs_review`
 * admin item when money may have been kept (`unknown`, `late_success`, `amount_mismatch`, `duplicate_success`),
 * in the opening transaction. The likely-returned-automatically cases (`no_callback`, `superseded_success`) raise
 * nothing. The item's key names the case, so an upgrade or a repeat never writes a second one.
 */
export async function raiseCaseAttention(
  tx: Tx,
  opened: { id: string; reason: ReconciliationReason; expectedAmountToman: number } | undefined,
  provider?: string | null,
): Promise<void> {
  if (!opened || !isNeedsReview(opened.reason, provider)) return;
  await recordNotificationEvent(tx, { kind: "attention", type: "reconciliation.needs_review", ids: { caseId: opened.id }, tokens: { caseType: opened.reason, amount: opened.expectedAmountToman } });
}
