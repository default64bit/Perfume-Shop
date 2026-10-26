import { sql } from "drizzle-orm";
import {
  check,
  customType,
  date,
  foreignKey,
  index,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz, toman, updatedAt, uuidPk } from "./_helpers";
import {
  paymentIntentKindEnum,
  reconciliationReasonEnum,
  reconciliationResolutionEnum,
  reconciliationStatusEnum,
  refundDestinationKindEnum,
  refundMethodEnum,
} from "./enums";
import { users } from "./identity";
import { orders } from "./orders";
import { paymentAttempts, paymentIntents } from "./payments";
import { walletLedgerEntries } from "./wallet";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

// A card number or IBAN/Sheba supplied by the user after a refund/return is approved. The whole value
// is stored only as a versioned AES-256-GCM envelope (key version | nonce | ciphertext | tag) built
// by the application. There is deliberately no last-4 or masked column. Rows are write-once; every
// decrypt is an audited read and the value must never reach logs, audit payloads, or URLs.
export const refundDestinations = pgTable(
  "refund_destinations",
  {
    id: uuidPk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    kind: refundDestinationKindEnum().notNull(),
    envelope: bytea().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("refund_destinations_user_idx").on(t.userId),
    check("refund_destinations_envelope_not_empty", sql`octet_length(${t.envelope}) > 0`),
  ],
);

// Ordinary full refund of an order cancelled before shipment: one row per order, one destination
// for the entire payable total. Pending means `completedAt IS NULL`; "awaiting destination" means a
// bank transfer with no destination yet. There is no separate refund state machine.
export const orderRefunds = pgTable(
  "order_refunds",
  {
    id: uuidPk(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    amountToman: toman().notNull(),
    method: refundMethodEnum().notNull(),
    refundDestinationId: uuid().references(() => refundDestinations.id, { onDelete: "restrict" }),
    approvedBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedAt: timestamptz().notNull().defaultNow(),
    completedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    completedAt: timestamptz(),
    externalReference: text(),
    // The date the admin says the bank transfer was made (a calendar day, not the completion time).
    transferredOn: date({ mode: "string" }),
    walletLedgerEntryId: uuid().references(() => walletLedgerEntries.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("order_refunds_order_unique").on(t.orderId),
    uniqueIndex("order_refunds_ledger_entry_unique").on(t.walletLedgerEntryId),
    index("order_refunds_approved_by_idx").on(t.approvedBy),
    index("order_refunds_pending_idx")
      .on(t.approvedAt)
      .where(sql`${t.completedAt} IS NULL`),
    check("order_refunds_amount_positive", sql`${t.amountToman} > 0`),
    check(
      "order_refunds_wallet_has_no_destination",
      sql`${t.method} <> 'wallet' OR ${t.refundDestinationId} IS NULL`,
    ),
    check(
      "order_refunds_completion_consistent",
      sql`(${t.completedAt} IS NULL AND ${t.completedBy} IS NULL AND ${t.walletLedgerEntryId} IS NULL AND ${t.externalReference} IS NULL)
        OR (${t.completedAt} IS NOT NULL AND ${t.completedBy} IS NOT NULL AND (
          (${t.method} = 'wallet' AND ${t.walletLedgerEntryId} IS NOT NULL)
          OR (${t.method} = 'bank_transfer' AND ${t.refundDestinationId} IS NOT NULL AND btrim(coalesce(${t.externalReference}, '')) <> '')
        ))`,
    ),
  ],
);

// Manual review of a payment outcome the system could not settle automatically. It never holds
// funds, never reopens an order, and never triggers another provider verification call.
// One case per attempt. Resolution records the evidence, actor, reason and confirmed amount.
export const paymentReconciliationCases = pgTable(
  "payment_reconciliation_cases",
  {
    id: uuidPk(),
    // The intent / attempt references are composite so a case can never point at an attempt that
    // belongs to a different intent, and so `intentKind` and `expectedAmountToman` are verified copies
    // of the intent's kind and the attempt's amount (see the foreign keys below).
    paymentIntentId: uuid().notNull(),
    paymentAttemptId: uuid().notNull(),
    intentKind: paymentIntentKindEnum().notNull(),
    expectedAmountToman: toman().notNull(),
    reason: reconciliationReasonEnum().notNull(),
    status: reconciliationStatusEnum().notNull().default("open"),
    openedAt: createdAt(),
    resolution: reconciliationResolutionEnum(),
    resolvedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    resolvedAt: timestamptz(),
    evidenceReference: text(),
    resolutionReason: text(),
    confirmedAmountToman: toman(),
    amountMismatchReason: text(),
    walletLedgerEntryId: uuid().references(() => walletLedgerEntries.id, { onDelete: "restrict" }),
    refundDestinationId: uuid().references(() => refundDestinations.id, { onDelete: "restrict" }),
    externalReference: text(),
    // When an admin asked the shopper for return details, and the date a manual return was made.
    returnDetailsRequestedAt: timestamptz(),
    transferredOn: date({ mode: "string" }),
  },
  (t) => [
    uniqueIndex("payment_reconciliation_cases_attempt_unique").on(t.paymentAttemptId),
    uniqueIndex("payment_reconciliation_cases_ledger_entry_unique").on(t.walletLedgerEntryId),
    index("payment_reconciliation_cases_open_idx")
      .on(t.openedAt)
      .where(sql`${t.status} = 'open'`),
    index("payment_reconciliation_cases_intent_idx").on(t.paymentIntentId),
    foreignKey({
      name: "payment_reconciliation_cases_attempt_fk",
      columns: [t.paymentAttemptId, t.paymentIntentId, t.expectedAmountToman],
      foreignColumns: [paymentAttempts.id, paymentAttempts.intentId, paymentAttempts.amountToman],
    }).onDelete("restrict"),
    foreignKey({
      name: "payment_reconciliation_cases_intent_fk",
      columns: [t.paymentIntentId, t.intentKind],
      foreignColumns: [paymentIntents.id, paymentIntents.kind],
    }).onDelete("restrict"),
    // Same intent and same amount as the ledger credit that resolved the case.
    foreignKey({
      name: "payment_reconciliation_cases_ledger_fk",
      columns: [t.walletLedgerEntryId, t.paymentIntentId, t.confirmedAmountToman],
      foreignColumns: [
        walletLedgerEntries.id,
        walletLedgerEntries.paymentIntentId,
        walletLedgerEntries.amountToman,
      ],
    }).onDelete("restrict"),
    check(
      "payment_reconciliation_cases_resolution_consistent",
      sql`(${t.status} = 'open' AND ${t.resolution} IS NULL AND ${t.resolvedBy} IS NULL AND ${t.resolvedAt} IS NULL AND ${t.walletLedgerEntryId} IS NULL)
        OR (${t.status} = 'resolved' AND ${t.resolution} IS NOT NULL AND ${t.resolvedBy} IS NOT NULL AND ${t.resolvedAt} IS NOT NULL
            AND btrim(coalesce(${t.evidenceReference}, '')) <> '' AND btrim(coalesce(${t.resolutionReason}, '')) <> '')`,
    ),
    check(
      "payment_reconciliation_cases_outcome_fields",
      sql`${t.resolution} IS NULL
        OR (${t.resolution} = 'wallet_credit' AND ${t.intentKind} = 'wallet_topup' AND ${t.walletLedgerEntryId} IS NOT NULL AND ${t.confirmedAmountToman} > 0)
        OR (${t.resolution} = 'manual_return' AND ${t.refundDestinationId} IS NOT NULL AND ${t.confirmedAmountToman} > 0
            AND btrim(coalesce(${t.externalReference}, '')) <> '')
        OR (${t.resolution} = 'no_funds_received' AND ${t.walletLedgerEntryId} IS NULL)`,
    ),
    // A confirmed amount that differs from the expected one needs an explicit mismatch reason.
    check(
      "payment_reconciliation_cases_mismatch_reason",
      sql`${t.confirmedAmountToman} IS NULL OR ${t.confirmedAmountToman} = ${t.expectedAmountToman}
        OR btrim(coalesce(${t.amountMismatchReason}, '')) <> ''`,
    ),
  ],
);
