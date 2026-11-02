import { ATTENTION_TYPES, type AttentionType } from "../constants/notification-catalog";
import type { PermissionKey } from "../constants/permissions";

// Every permission an attention type can be stored with (`refund.details_added` is raised for refunds and for
// reconciliation returns), so the Type select can offer exactly the types an admin could see.
const EXTRA_TYPE_PERMISSIONS: Partial<Record<AttentionType, readonly PermissionKey[]>> = {
  "refund.details_added": ["issue-refunds", "resolve-payment-reconciliation"],
};
const SINGLE_TYPE_PERMISSION: Record<Exclude<AttentionType, keyof typeof EXTRA_TYPE_PERMISSIONS>, PermissionKey> = {
  "order.awaiting_processing": "manage-order-fulfillment",
  "cancellation.requested": "review-cancellation-requests",
  "refund.awaiting_completion": "issue-refunds",
  "reconciliation.needs_review": "resolve-payment-reconciliation",
  "review.awaiting_moderation": "moderate-reviews",
  "contact.message_waiting": "manage-shop-content",
};

/** The attention types an admin holding these permissions can see in the inbox. */
export function visibleAttentionTypes(permissions: readonly string[]): AttentionType[] {
  return (Object.keys(ATTENTION_TYPES) as AttentionType[]).filter((type) => {
    const needed = EXTRA_TYPE_PERMISSIONS[type] ?? [SINGLE_TYPE_PERMISSION[type as keyof typeof SINGLE_TYPE_PERMISSION]];
    return needed.some((key) => permissions.includes(key));
  });
}
