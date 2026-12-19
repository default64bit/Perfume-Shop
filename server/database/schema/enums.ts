import { pgEnum } from "drizzle-orm/pg-core";
import * as v from "../../../shared/constants/database-enums";

export const localeEnum = pgEnum("locale", v.LOCALES);

export const userStatusEnum = pgEnum("user_status", v.USER_STATUSES);
export const otpPurposeEnum = pgEnum("otp_purpose", v.OTP_PURPOSES);

export const perfumeStatusEnum = pgEnum("perfume_status", v.PERFUME_STATUSES);
export const perfumeAvailabilityEnum = pgEnum("perfume_availability", v.PERFUME_AVAILABILITIES);
export const perfumeGenderEnum = pgEnum("perfume_gender", v.PERFUME_GENDERS);
export const perfumeTemperatureEnum = pgEnum("perfume_temperature", v.PERFUME_TEMPERATURES);
export const mediaBucketEnum = pgEnum("media_bucket", v.MEDIA_BUCKETS);
export const mediaPurposeEnum = pgEnum("media_purpose", v.MEDIA_PURPOSES);
export const promotionTargetKindEnum = pgEnum("promotion_target_kind", v.PROMOTION_TARGET_KINDS);

export const reviewStatusEnum = pgEnum("review_status", v.REVIEW_STATUSES);
export const catalogEventKindEnum = pgEnum("catalog_event_kind", v.CATALOG_EVENT_KINDS);

export const orderStateEnum = pgEnum("order_state", v.ORDER_STATES);
export const actorTypeEnum = pgEnum("actor_type", v.ACTOR_TYPES);
export const cancellationRequestStatusEnum = pgEnum(
  "cancellation_request_status",
  v.CANCELLATION_REQUEST_STATUSES,
);

export const paymentIntentKindEnum = pgEnum("payment_intent_kind", v.PAYMENT_INTENT_KINDS);
export const paymentIntentStatusEnum = pgEnum("payment_intent_status", v.PAYMENT_INTENT_STATUSES);
export const paymentAttemptStatusEnum = pgEnum(
  "payment_attempt_status",
  v.PAYMENT_ATTEMPT_STATUSES,
);
export const reconciliationReasonEnum = pgEnum(
  "reconciliation_reason",
  v.RECONCILIATION_REASONS,
);
export const reconciliationStatusEnum = pgEnum(
  "reconciliation_status",
  v.RECONCILIATION_STATUSES,
);
export const reconciliationResolutionEnum = pgEnum(
  "reconciliation_resolution",
  v.RECONCILIATION_RESOLUTIONS,
);
export const refundMethodEnum = pgEnum("refund_method", v.REFUND_METHODS);
export const refundDestinationKindEnum = pgEnum(
  "refund_destination_kind",
  v.REFUND_DESTINATION_KINDS,
);

export const walletLedgerEntryTypeEnum = pgEnum(
  "wallet_ledger_entry_type",
  v.WALLET_LEDGER_ENTRY_TYPES,
);
export const walletHoldStatusEnum = pgEnum("wallet_hold_status", v.WALLET_HOLD_STATUSES);
export const discountReservationStatusEnum = pgEnum(
  "discount_reservation_status",
  v.DISCOUNT_RESERVATION_STATUSES,
);

export const policyPageKeyEnum = pgEnum("policy_page_key", v.POLICY_PAGE_KEYS);
export const contactLinkGroupEnum = pgEnum("contact_link_group", v.CONTACT_LINK_GROUPS);
export const contactMessageStatusEnum = pgEnum("contact_message_status", v.CONTACT_MESSAGE_STATUSES);
export const blogLocaleStatusEnum = pgEnum("blog_locale_status", v.BLOG_LOCALE_STATUSES);

export const notificationChannelEnum = pgEnum("notification_channel", v.NOTIFICATION_CHANNELS);
export const outboxStatusEnum = pgEnum("outbox_status", v.OUTBOX_STATUSES);
export const telegramBindingStatusEnum = pgEnum(
  "telegram_binding_status",
  v.TELEGRAM_BINDING_STATUSES,
);
export const auditOutcomeEnum = pgEnum("audit_outcome", v.AUDIT_OUTCOMES);
