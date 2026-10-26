import { sql } from "drizzle-orm";
import { check, index, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, toman, updatedAt, uuidPk } from "./_helpers";
import { walletHoldStatusEnum, walletLedgerEntryTypeEnum } from "./enums";
import { users } from "./identity";
import { orders } from "./orders";
import { paymentIntents } from "./payments";

// One wallet per user, created lazily by the first credit or hold (a user with no row reads as zeros). The two cached counters are
// maintained atomically with each ledger/hold write; the CHECKs make "available-to-spend never
// negative" a database guarantee. The immutable ledger remains the source of truth and tests verify
// the counters against it. available-to-spend = posted_balance - held_total.
export const walletAccounts = pgTable(
  "wallet_accounts",
  {
    id: uuidPk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    postedBalanceToman: toman().notNull().default(0),
    heldTotalToman: toman().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("wallet_accounts_user_unique").on(t.userId),
    index("wallet_accounts_updated_idx").on(t.updatedAt.desc(), t.id.desc()),
    check("wallet_accounts_posted_nonnegative", sql`${t.postedBalanceToman} >= 0`),
    check("wallet_accounts_held_nonnegative", sql`${t.heldTotalToman} >= 0`),
    check("wallet_accounts_available_nonnegative", sql`${t.postedBalanceToman} >= ${t.heldTotalToman}`),
  ],
);

// Immutable signed movements (update/delete rejected by a trigger). Corrections are compensating
// entries. Holds are NOT ledger entries.
export const walletLedgerEntries = pgTable(
  "wallet_ledger_entries",
  {
    id: uuidPk(),
    walletAccountId: uuid()
      .notNull()
      .references(() => walletAccounts.id, { onDelete: "restrict" }),
    type: walletLedgerEntryTypeEnum().notNull(),
    amountToman: toman().notNull(),
    balanceAfterToman: toman().notNull(),
    orderId: uuid().references(() => orders.id, { onDelete: "restrict" }),
    paymentIntentId: uuid().references(() => paymentIntents.id, { onDelete: "restrict" }),
    actorUserId: uuid().references(() => users.id, { onDelete: "restrict" }),
    reason: text(),
    idempotencyKey: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // Referenced by the composite FK from payment_reconciliation_cases: same intent, same amount.
    unique("wallet_ledger_entries_id_intent_amount_unique").on(t.id, t.paymentIntentId, t.amountToman),
    uniqueIndex("wallet_ledger_entries_idempotency_key_unique").on(t.idempotencyKey),
    uniqueIndex("wallet_ledger_entries_one_order_debit_unique")
      .on(t.orderId)
      .where(sql`${t.type} = 'order_debit'`),
    uniqueIndex("wallet_ledger_entries_one_refund_credit_unique")
      .on(t.orderId)
      .where(sql`${t.type} = 'refund_credit'`),
    uniqueIndex("wallet_ledger_entries_one_topup_credit_unique")
      .on(t.paymentIntentId)
      .where(sql`${t.type} IN ('topup_credit', 'late_topup_credit')`),
    index("wallet_ledger_entries_history_idx").on(t.walletAccountId, t.createdAt.desc()),
    check("wallet_ledger_entries_amount_nonzero", sql`${t.amountToman} <> 0`),
    check("wallet_ledger_entries_balance_after_nonnegative", sql`${t.balanceAfterToman} >= 0`),
    check(
      "wallet_ledger_entries_sign_matches_type",
      sql`(${t.type} IN ('topup_credit', 'late_topup_credit', 'refund_credit') AND ${t.amountToman} > 0)
        OR (${t.type} = 'order_debit' AND ${t.amountToman} < 0)
        OR ${t.type} = 'adjustment'`,
    ),
    check(
      "wallet_ledger_entries_links_match_type",
      sql`(${t.type} IN ('order_debit', 'refund_credit') AND ${t.orderId} IS NOT NULL)
        OR (${t.type} IN ('topup_credit', 'late_topup_credit') AND ${t.paymentIntentId} IS NOT NULL)
        OR (${t.type} = 'adjustment' AND ${t.actorUserId} IS NOT NULL AND btrim(coalesce(${t.reason}, '')) <> '')`,
    ),
  ],
);

// A hold reduces available-to-spend without touching the posted balance. It belongs to one pending
// order and is consumed (by settlement) or released (by cancellation/expiry) exactly once.
export const walletHolds = pgTable(
  "wallet_holds",
  {
    id: uuidPk(),
    walletAccountId: uuid()
      .notNull()
      .references(() => walletAccounts.id, { onDelete: "restrict" }),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    amountToman: toman().notNull(),
    status: walletHoldStatusEnum().notNull().default("active"),
    createdAt: createdAt(),
    resolvedAt: timestamptz(),
  },
  (t) => [
    uniqueIndex("wallet_holds_order_unique").on(t.orderId),
    index("wallet_holds_active_idx")
      .on(t.walletAccountId)
      .where(sql`${t.status} = 'active'`),
    check("wallet_holds_amount_positive", sql`${t.amountToman} > 0`),
    check(
      "wallet_holds_resolved_matches_status",
      sql`(${t.status} = 'active') = (${t.resolvedAt} IS NULL)`,
    ),
  ],
);
