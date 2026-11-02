import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz, toman, updatedAt, uuidPk } from "./_helpers";
import {
  localeEnum,
  paymentAttemptStatusEnum,
  paymentIntentKindEnum,
  paymentIntentStatusEnum,
} from "./enums";
import { users } from "./identity";
import { orders } from "./orders";

// One thing to pay through the gateway: the gateway remainder of a pending order, or a wallet
// top-up. Owns the deadline (created + 15 min, +10 min per shopper-initiated redirect) and the
// redirect counter (max 3). A wallet-only order has no intent. A user may have many open top-ups.
export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: uuidPk(),
    kind: paymentIntentKindEnum().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    orderId: uuid().references(() => orders.id, { onDelete: "restrict" }),
    amountToman: toman().notNull(),
    // The shopper's locale when the payment was started, so the gateway callback can send them back
    // to the right language (`/en/...` or unprefixed Persian).
    locale: localeEnum().notNull(),
    status: paymentIntentStatusEnum().notNull().default("open"),
    deadlineAt: timestamptz().notNull(),
    redirectCount: smallint().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Referenced by composite FKs from payment_reconciliation_cases (constraints, so they exist before the FKs).
    unique("payment_intents_id_kind_unique").on(t.id, t.kind),
    uniqueIndex("payment_intents_order_unique").on(t.orderId),
    index("payment_intents_open_deadline_idx")
      .on(t.deadlineAt)
      .where(sql`${t.status} = 'open'`),
    index("payment_intents_user_idx").on(t.userId, t.createdAt.desc()),
    check("payment_intents_amount_positive", sql`${t.amountToman} > 0`),
    check("payment_intents_redirect_cap", sql`${t.redirectCount} BETWEEN 0 AND 3`),
    check(
      "payment_intents_order_link_matches_kind",
      sql`(${t.kind} = 'order') = (${t.orderId} IS NOT NULL)`,
    ),
  ],
);

// One shopper-initiated redirect. Only the latest is current; earlier ones are superseded and can
// never settle the intent. Duplicate callbacks are neutralised by the unique authority / reference
// keys and by `verificationStartedAt`, which is set by a conditional update so that at most one
// server-side verification request is ever made per attempt.
export const paymentAttempts = pgTable(
  "payment_attempts",
  {
    id: uuidPk(),
    intentId: uuid()
      .notNull()
      .references(() => paymentIntents.id, { onDelete: "restrict" }),
    provider: text().notNull(),
    sequence: smallint().notNull(),
    idempotencyKey: text().notNull(),
    status: paymentAttemptStatusEnum().notNull().default("created"),
    isCurrent: boolean().notNull().default(true),
    authority: text(),
    providerReference: text(),
    amountToman: toman().notNull(),
    safeResponseCode: text(),
    redirectedAt: timestamptz(),
    callbackReceivedAt: timestamptz(),
    verificationStartedAt: timestamptz(),
    verifiedAt: timestamptz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("payment_attempts_id_intent_amount_unique").on(t.id, t.intentId, t.amountToman),
    uniqueIndex("payment_attempts_intent_sequence_unique").on(t.intentId, t.sequence),
    uniqueIndex("payment_attempts_idempotency_key_unique").on(t.idempotencyKey),
    uniqueIndex("payment_attempts_one_current_unique")
      .on(t.intentId)
      .where(sql`${t.isCurrent}`),
    uniqueIndex("payment_attempts_provider_authority_unique")
      .on(t.provider, t.authority)
      .where(sql`${t.authority} IS NOT NULL`),
    uniqueIndex("payment_attempts_provider_reference_unique")
      .on(t.provider, t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL`),
    // Analytics dates a gateway attempt by the moment it was redirected.
    index("payment_attempts_redirected_at_idx").on(t.redirectedAt, t.intentId, t.status, t.safeResponseCode, t.sequence, t.callbackReceivedAt),
    check("payment_attempts_sequence_range", sql`${t.sequence} BETWEEN 1 AND 3`),
    check("payment_attempts_amount_positive", sql`${t.amountToman} > 0`),
    check(
      "payment_attempts_superseded_not_current",
      sql`NOT (${t.status} = 'superseded' AND ${t.isCurrent})`,
    ),
    check(
      "payment_attempts_succeeded_is_verified",
      sql`${t.status} <> 'succeeded' OR (${t.verifiedAt} IS NOT NULL AND ${t.providerReference} IS NOT NULL)`,
    ),
  ],
);
