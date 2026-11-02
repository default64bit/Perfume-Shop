import { IconAlertTriangle, IconBan, IconCreditCard, IconMessageCircle, IconPackage, IconReceiptRefund, IconStar } from "@tabler/icons-vue";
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
  "contact.message_waiting": IconMessageCircle,
};

/** One tint per attention type: a soft background with a readable icon colour in light and dark. */
export const INBOX_TYPE_COLORS: Record<AttentionType, string> = {
  "order.awaiting_processing": "bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-400",
  "cancellation.requested": "bg-red-500/15 text-red-600 dark:bg-red-400/20 dark:text-red-400",
  "refund.awaiting_completion": "bg-violet-500/15 text-violet-600 dark:bg-violet-400/20 dark:text-violet-400",
  "refund.details_added": "bg-emerald-500/15 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-400",
  "reconciliation.needs_review": "bg-amber-500/15 text-amber-600 dark:bg-amber-400/20 dark:text-amber-400",
  "review.awaiting_moderation": "bg-pink-500/15 text-pink-600 dark:bg-pink-400/20 dark:text-pink-400",
  "contact.message_waiting": "bg-teal-500/15 text-teal-600 dark:bg-teal-400/20 dark:text-teal-400",
};
