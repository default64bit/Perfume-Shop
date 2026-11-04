import type { Locale } from "./database-enums";
import type { PermissionKey } from "./permissions";

// The two notification catalogs (.specs/notifications/spec.md): the customer SMS templates and the admin
// attention types. Typed constants shared by the server (queueing, config validation) and, later, the inbox
// and the external admin channels, so keys, tokens, permissions, links and copy live in one place.
// All fa/en copy below is a draft awaiting owner approval (i18n/unapproved.md).

export type SmsTokenName = "number" | "total" | "amount" | "trackingCode";

/** The part of a refund-related event that identifies its source: a refund, or a reconciliation return. */
export type RefundOrCaseSubject = { refundId: string } | { caseId: string };
const refundOrCase = (subject: RefundOrCaseSubject) => ("refundId" in subject ? `refund:${subject.refundId}` : `case:${subject.caseId}`);

export interface SmsTemplate<Subject> {
  /** Token names in the order the provider template takes them (never more than three). */
  tokens: readonly SmsTokenName[];
  /** Key of the deployment variable that holds this event's provider template, per locale. */
  configKey: SmsTemplateConfigKey;
  /** Draft copy with `{1}`..`{3}` for the tokens; used by an in-house adapter and in tests. */
  copy: Record<Locale, string>;
  dedupe: (subject: Subject) => string;
}

export const SMS_TEMPLATE_CONFIG_KEYS = [
  "otp",
  "orderPaid",
  "orderShipped",
  "orderShippedUntracked",
  "orderDelivered",
  "cancellationApproved",
  "cancellationRejected",
  "refundDetailsNeeded",
  "refundCompleted",
] as const;
export type SmsTemplateConfigKey = (typeof SMS_TEMPLATE_CONFIG_KEYS)[number];

/** `NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_EN` for `("orderShippedUntracked", "en")`. */
export function smsTemplateEnvName(key: SmsTemplateConfigKey, locale: Locale): string {
  return `NUXT_SMS_TEMPLATE_${key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}_${locale.toUpperCase()}`;
}

// The cancellation-rejection reason is never an SMS token. A top-up credited after review sends no SMS.
export const SMS_TEMPLATES = {
  "order.paid": {
    tokens: ["number", "total"],
    configKey: "orderPaid",
    copy: { en: "Order {1} is confirmed. Paid: {2} Toman.", fa: "سفارش {1} ثبت و تأیید شد. مبلغ پرداختی: {2} تومان." },
    dedupe: (s: { orderId: string }) => `sms:order.paid:${s.orderId}`,
  },
  "order.shipped": {
    tokens: ["number", "trackingCode"],
    configKey: "orderShipped",
    copy: { en: "Order {1} has shipped. Tracking code: {2}.", fa: "سفارش {1} ارسال شد. کد رهگیری: {2}." },
    dedupe: (s: { orderId: string }) => `sms:order.shipped:${s.orderId}`,
  },
  // Providers reject empty tokens, so an order shipped without a tracking code has its own template. It shares
  // the shipped dedupe key: an order logically sends one shipped SMS.
  "order.shipped_untracked": {
    tokens: ["number"],
    configKey: "orderShippedUntracked",
    copy: { en: "Order {1} has shipped.", fa: "سفارش {1} ارسال شد." },
    dedupe: (s: { orderId: string }) => `sms:order.shipped:${s.orderId}`,
  },
  "order.delivered": {
    tokens: ["number"],
    configKey: "orderDelivered",
    copy: { en: "Order {1} is marked delivered.", fa: "سفارش {1} تحویل‌شده ثبت شد." },
    dedupe: (s: { orderId: string }) => `sms:order.delivered:${s.orderId}`,
  },
  "order.cancellation_approved": {
    tokens: ["number"],
    configKey: "cancellationApproved",
    copy: { en: "Your cancellation of order {1} was approved. Your refund follows.", fa: "لغو سفارش {1} تأیید شد. بازگشت وجه شما در ادامه انجام می‌شود." },
    dedupe: (s: { requestId: string }) => `sms:order.cancellation_approved:${s.requestId}`,
  },
  "order.cancellation_rejected": {
    tokens: ["number"],
    configKey: "cancellationRejected",
    copy: { en: "Your cancellation request for order {1} was declined. See the reason in your orders.", fa: "درخواست لغو سفارش {1} پذیرفته نشد. دلیل را در بخش سفارش‌های من ببینید." },
    dedupe: (s: { requestId: string }) => `sms:order.cancellation_rejected:${s.requestId}`,
  },
  "order.refund_details_needed": {
    tokens: ["number"],
    configKey: "refundDetailsNeeded",
    copy: { en: "Add your card or IBAN in order {1} so the shop can send your money back.", fa: "برای بازگرداندن وجه، شماره کارت یا شبا را در سفارش {1} ثبت کنید." },
    dedupe: (s: RefundOrCaseSubject) => `sms:order.refund_details_needed:${refundOrCase(s)}`,
  },
  "order.refund_completed": {
    tokens: ["number", "amount"],
    configKey: "refundCompleted",
    copy: { en: "We sent back {2} Toman for order {1}.", fa: "مبلغ {2} تومان برای سفارش {1} بازگردانده شد." },
    dedupe: (s: RefundOrCaseSubject) => `sms:order.refund_completed:${refundOrCase(s)}`,
  },
} as const satisfies Record<string, SmsTemplate<never>>;

/**
 * The sign-in code message. OTP is not an outbox event (it is sent directly and never queued), so it is not in
 * SMS_TEMPLATES; its single token is the code. Draft copy awaiting owner approval, like the rest of this file.
 */
export const OTP_SMS_TEMPLATE = {
  configKey: "otp",
  copy: { en: "Your sign-in code: {1}", fa: "کد ورود شما: {1}" },
} as const satisfies { configKey: SmsTemplateConfigKey; copy: Record<Locale, string> };

export type SmsEventKey = keyof typeof SMS_TEMPLATES;
export type SmsSubject<K extends SmsEventKey> = Parameters<(typeof SMS_TEMPLATES)[K]["dedupe"]>[0];

export function smsDedupeKey<K extends SmsEventKey>(event: K, subject: SmsSubject<K>): string {
  return (SMS_TEMPLATES[event].dedupe as (s: SmsSubject<K>) => string)(subject);
}

/** Fills `{1}`..`{3}` with the tokens, in order. */
export function renderCopy(copy: string, tokens: readonly string[]): string {
  return copy.replace(/\{(\d)\}/g, (_, index: string) => tokens[Number(index) - 1] ?? "");
}

export type AttentionTokenName = "orderNumber" | "amount" | "caseType" | "perfumeNameFa" | "perfumeNameEn";

export interface AttentionSource {
  type: string;
  id: string;
}

export interface AttentionDefinition<Ids> {
  /** A short title: the inbox's Type select and the bold first line of an external message. Draft copy. */
  title: Record<Locale, string>;
  /** Non-personal token names, at most three. Stored raw on the notification; the reader formats them for its locale. */
  tokens: readonly AttentionTokenName[];
  /** Draft copy with `{1}`..`{3}` for the tokens in `tokens`; a localized pair uses only the placeholder for its own locale. */
  copy: Record<Locale, string>;
  permission: (ids: Ids) => PermissionKey;
  /** Admin-panel path without a locale prefix. */
  link: (ids: Ids) => string;
  dedupe: (ids: Ids) => string;
  source: (ids: Ids) => AttentionSource;
}

type DetailsIds = { orderId: string; refundId: string } | { caseId: string };

export const ATTENTION_TYPES = {
  "order.awaiting_processing": {
    title: { en: "Order waiting to be processed", fa: "سفارش منتظر پردازش" },
    tokens: ["orderNumber", "amount"],
    copy: { en: "Order {1} is paid and waiting to be processed ({2} Toman).", fa: "سفارش {1} پرداخت شده و منتظر پردازش است ({2} تومان)." },
    permission: () => "manage-order-fulfillment",
    link: (ids: { orderId: string }) => `/admin/orders/${ids.orderId}`,
    dedupe: (ids: { orderId: string }) => `attention:order-paid:${ids.orderId}`,
    source: (ids: { orderId: string }) => ({ type: "order", id: ids.orderId }),
  },
  "cancellation.requested": {
    title: { en: "Cancellation requested", fa: "درخواست لغو" },
    tokens: ["orderNumber"],
    copy: { en: "A cancellation was requested for order {1}.", fa: "برای سفارش {1} درخواست لغو ثبت شده است." },
    permission: () => "review-cancellation-requests",
    link: (ids: { requestId: string; orderId: string }) => `/admin/orders/${ids.orderId}`,
    dedupe: (ids: { requestId: string; orderId: string }) => `attention:cancellation:${ids.requestId}`,
    source: (ids: { requestId: string; orderId: string }) => ({ type: "cancellation_request", id: ids.requestId }),
  },
  "refund.awaiting_completion": {
    title: { en: "Refund waiting to be completed", fa: "بازگشت وجه در انتظار انجام" },
    tokens: ["orderNumber", "amount"],
    copy: { en: "Order {1} was cancelled. A refund of {2} Toman is waiting to be completed.", fa: "سفارش {1} لغو شد. بازگشت وجه {2} تومان در انتظار انجام است." },
    permission: () => "issue-refunds",
    link: (ids: { orderId: string }) => `/admin/orders/${ids.orderId}`,
    dedupe: (ids: { orderId: string }) => `attention:refund:${ids.orderId}`,
    source: (ids: { orderId: string }) => ({ type: "order", id: ids.orderId }),
  },
  // A refund's details go to the refund panel; a reconciliation return's details go to the case.
  "refund.details_added": {
    title: { en: "Return details added", fa: "ثبت اطلاعات بازگشت وجه" },
    tokens: ["orderNumber"],
    copy: { en: "The shopper added return details for order {1}.", fa: "خریدار اطلاعات بازگشت وجه سفارش {1} را ثبت کرد." },
    permission: (ids: DetailsIds): PermissionKey => ("caseId" in ids ? "resolve-payment-reconciliation" : "issue-refunds"),
    link: (ids: DetailsIds) => ("caseId" in ids ? `/admin/payment-reconciliation?case=${ids.caseId}` : `/admin/orders/${ids.orderId}`),
    dedupe: (ids: DetailsIds) => ("caseId" in ids ? `attention:details:case:${ids.caseId}` : `attention:details:refund:${ids.refundId}`),
    source: (ids: DetailsIds) => ("caseId" in ids ? { type: "payment_reconciliation_case", id: ids.caseId } : { type: "order_refund", id: ids.refundId }),
  },
  "reconciliation.needs_review": {
    title: { en: "Payment needs review", fa: "پرداخت نیازمند بررسی" },
    tokens: ["caseType", "amount"],
    copy: { en: "A payment needs review ({1}): {2} Toman.", fa: "یک پرداخت نیازمند بررسی است ({1}): {2} تومان." },
    permission: () => "resolve-payment-reconciliation",
    link: (ids: { caseId: string }) => `/admin/payment-reconciliation?case=${ids.caseId}`,
    dedupe: (ids: { caseId: string }) => `attention:case:${ids.caseId}`,
    source: (ids: { caseId: string }) => ({ type: "payment_reconciliation_case", id: ids.caseId }),
  },
  "review.awaiting_moderation": {
    title: { en: "Review waiting for moderation", fa: "نظر در انتظار بررسی" },
    tokens: ["perfumeNameFa", "perfumeNameEn"],
    copy: { en: "A review of {2} is waiting for moderation.", fa: "نظر جدیدی دربارهٔ {1} در انتظار بررسی است." },
    permission: () => "moderate-reviews",
    link: (ids: { reviewId: string }) => `/admin/reviews?review=${ids.reviewId}`,
    dedupe: (ids: { reviewId: string }) => `attention:review:${ids.reviewId}`,
    source: (ids: { reviewId: string }) => ({ type: "review", id: ids.reviewId }),
  },
  // No tokens at all: the sender's name, phone and text never reach the inbox row, the outbox or Telegram.
  "contact.message_waiting": {
    title: { en: "Contact message waiting", fa: "پیام تماس در انتظار پاسخ" },
    tokens: [],
    copy: { en: "A contact message is waiting for a reply.", fa: "یک پیام تماس منتظر پاسخ است." },
    permission: () => "manage-shop-content",
    link: (ids: { messageId: string }) => `/admin/shop-content?tab=messages&message=${ids.messageId}`,
    dedupe: (ids: { messageId: string }) => `attention:contact-message:${ids.messageId}`,
    source: (ids: { messageId: string }) => ({ type: "contact_message", id: ids.messageId }),
  },
} as const satisfies Record<string, AttentionDefinition<never>>;

export type AttentionType = keyof typeof ATTENTION_TYPES;
export type AttentionIds<T extends AttentionType> = Parameters<(typeof ATTENTION_TYPES)[T]["dedupe"]>[0];

export const attentionPermission = <T extends AttentionType>(type: T, ids: AttentionIds<T>): PermissionKey => (ATTENTION_TYPES[type].permission as (i: AttentionIds<T>) => PermissionKey)(ids);
export const attentionLink = <T extends AttentionType>(type: T, ids: AttentionIds<T>): string => (ATTENTION_TYPES[type].link as (i: AttentionIds<T>) => string)(ids);
export const attentionDedupeKey = <T extends AttentionType>(type: T, ids: AttentionIds<T>): string => (ATTENTION_TYPES[type].dedupe as (i: AttentionIds<T>) => string)(ids);
export const attentionSource = <T extends AttentionType>(type: T, ids: AttentionIds<T>): AttentionSource => (ATTENTION_TYPES[type].source as (i: AttentionIds<T>) => AttentionSource)(ids);
