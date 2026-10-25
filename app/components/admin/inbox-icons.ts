import { IconAlertTriangle, IconBan, IconCreditCard, IconPackage, IconReceiptRefund, IconStar } from "@tabler/icons-vue";
import type { Component } from "vue";
import type { AttentionType } from "~~/shared/constants/notification-catalog";

/** One icon per attention type, shown at the start of an inbox item. */
export const INBOX_TYPE_ICONS: Record<AttentionType, Component> = {
  "order.awaiting_processing": IconPackage,
  "cancellation.requested": IconBan,
  "refund.awaiting_completion": IconReceiptRefund,
  "refund.details_added": IconCreditCard,
  "reconciliation.needs_review": IconAlertTriangle,
  "review.awaiting_moderation": IconStar,
};
