import { ATTENTION_TYPES, renderCopy, type AttentionType } from "../constants/notification-catalog";
import type { Locale } from "../constants/database-enums";
import { formatToman } from "./mega-menu";
import { toLocaleDigits } from "./locale-digits";

// How an attention item's stored raw tokens read in a message for one locale. Used by the external admin channels
// (the inbox formats the same tokens for its reader). All labels below are drafts awaiting approval (i18n/unapproved.md).

const CASE_TYPE_LABELS: Record<string, Record<Locale, string>> = {
  unknown: { en: "unknown result", fa: "نتیجهٔ نامشخص" },
  late_success: { en: "late payment", fa: "پرداخت دیرهنگام" },
  amount_mismatch: { en: "amount mismatch", fa: "مغایرت مبلغ" },
  duplicate_success: { en: "duplicate payment", fa: "پرداخت تکراری" },
};

function formatAttentionToken(name: string, value: string, locale: Locale): string {
  if (name === "amount") return formatToman(Number(value), locale);
  if (name === "orderNumber") return toLocaleDigits(value, locale);
  if (name === "caseType") return CASE_TYPE_LABELS[value]?.[locale] ?? value;
  return value;
}

/** The short title of an attention type in a locale: the inbox's Type select and the first line of an external message. */
export const attentionTitle = (type: AttentionType, locale: Locale): string => ATTENTION_TYPES[type].title[locale];

/** The message text of an attention item for a locale, with its tokens formatted (no link, no personal data). */
export function renderAttentionText(type: AttentionType, tokens: readonly string[], locale: Locale): string {
  const definition = ATTENTION_TYPES[type];
  const names = definition.tokens as readonly string[];
  const formatted = names.map((name, index) => formatAttentionToken(name, tokens[index] ?? "", locale));
  return renderCopy(definition.copy[locale], formatted);
}

/**
 * The admin-panel path (no locale prefix) an attention item's message links to, from its stored source. Where the
 * source id is not the page's own id (a cancellation request, a refund), the link falls back to the inbox.
 */
export function attentionLinkFromSource(_type: AttentionType, sourceEntityType: string, sourceEntityId: string): string {
  if (sourceEntityType === "order") return `/admin/orders/${sourceEntityId}`;
  if (sourceEntityType === "payment_reconciliation_case") return `/admin/payment-reconciliation?case=${sourceEntityId}`;
  if (sourceEntityType === "review") return `/admin/reviews?review=${sourceEntityId}`;
  if (sourceEntityType === "contact_message") return `/admin/shop-content?tab=messages&message=${sourceEntityId}`;
  return "/admin/notifications";
}
