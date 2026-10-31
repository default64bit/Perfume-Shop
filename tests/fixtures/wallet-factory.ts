import { randomUUID } from "node:crypto";
import type { Query } from "./review-factory";

export type LedgerType = "topup_credit" | "late_topup_credit" | "order_debit" | "refund_credit" | "adjustment";
export type IntentStatus = "open" | "settled" | "expired" | "cancelled";
export type ReconciliationReason = "unknown" | "late_success" | "superseded_success" | "duplicate_success" | "amount_mismatch" | "no_callback";

export interface LedgerOptions {
  accountId: string;
  type: LedgerType;
  /** Signed integer Toman; the sign must match the type (debits are negative). */
  amountToman: number;
  createdAt?: Date;
  /** Order debit and refund credit link to an order; one is created for the user when omitted. */
  orderId?: string;
  /** Top-up credits link to a payment intent; one is created when omitted. */
  paymentIntentId?: string;
  /** An adjustment needs an admin and a reason; both are created when omitted. */
  actorUserId?: string;
  reason?: string;
}

export interface IntentOptions {
  userId: string;
  amountToman?: number;
  status?: IntentStatus;
  /** Defaults to 15 minutes after creation. */
  deadlineAt?: Date;
  redirectCount?: number;
  locale?: "fa" | "en";
  kind?: "wallet_topup" | "order";
  createdAt?: Date;
}

/**
 * Wallet, ledger and payment test data (wallet spec, payments spec). The ledger is the source of
 * truth and the account's two counters are kept in step by the helpers that post entries and holds,
 * the way the services will: `post` writes the entry with its balance-after and moves the posted
 * counter, `hold` writes an active hold and moves the held counter. Phone numbers are unique per
 * factory; every row is created through the same constraints as production.
 */
export function createWalletFactory(q: Query) {
  let users = 0;
  let keys = 0;

  async function user() {
    users += 1;
    const phone = `+98915${String(users).padStart(7, "0")}`;
    return (await q("INSERT INTO users (phone_e164, phone_verified_at) VALUES ($1, now()) RETURNING id", [phone]))[0]!.id as string;
  }

  /** A wallet account with the given counters (zero by default). Use `post` to build one from the ledger instead. */
  async function account(options: { userId: string; postedBalanceToman?: number; heldTotalToman?: number }) {
    const rows = await q("INSERT INTO wallet_accounts (user_id, posted_balance_toman, held_total_toman) VALUES ($1,$2,$3) RETURNING id", [
      options.userId,
      options.postedBalanceToman ?? 0,
      options.heldTotalToman ?? 0,
    ]);
    return rows[0]!.id as string;
  }

  /** The id of the user's existing wallet account, or null (the wallet is created lazily). */
  async function accountOf(userId: string) {
    const rows = await q("SELECT id FROM wallet_accounts WHERE user_id = $1", [userId]);
    return (rows[0]?.id as string | undefined) ?? null;
  }

  async function order(userId: string) {
    const rows = await q(
      `INSERT INTO orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
         delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman, list_subtotal_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
         qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected, gift_wrap_fee_toman, payable_total_toman)
       VALUES ($1,'pending_payment','fa','A','B','+989120000000','Tehran','Tehran','1234567890','street','+989120000001',100,100,0,50,999999,100,false,50,false,0,150)
       RETURNING id, order_number`,
      [userId],
    );
    return { id: rows[0]!.id as string, orderNumber: Number(rows[0]!.order_number) };
  }

  async function intent(options: IntentOptions) {
    const createdAt = options.createdAt ?? new Date();
    const rows = await q(
      `INSERT INTO payment_intents (kind, user_id, order_id, amount_toman, locale, status, deadline_at, redirect_count, created_at)
       VALUES ($1,$2,$3,$4,$9,$5,$6,$7,$8) RETURNING id`,
      [
        options.kind ?? "wallet_topup",
        options.userId,
        options.kind === "order" ? (await order(options.userId)).id : null,
        options.amountToman ?? 100_000,
        options.status ?? "open",
        options.deadlineAt ?? new Date(createdAt.getTime() + 15 * 60_000),
        options.redirectCount ?? 0,
        createdAt,
        options.locale ?? "fa",
      ],
    );
    return rows[0]!.id as string;
  }

  async function attempt(options: { intentId: string; amountToman?: number; sequence?: number; status?: "created" | "redirected" | "failed" | "unknown" | "superseded"; isCurrent?: boolean }) {
    keys += 1;
    const sequence = options.sequence ?? 1;
    const status = options.status ?? "redirected";
    const rows = await q(
      `INSERT INTO payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, authority, amount_toman)
       VALUES ($1,'zarinpal',$2,$3,$4,$5,$6,$7) RETURNING id`,
      [options.intentId, sequence, `attempt-${randomUUID()}-${keys}`, status, options.isCurrent ?? status !== "superseded", `A${randomUUID().replaceAll("-", "")}`, options.amountToman ?? 100_000],
    );
    return rows[0]!.id as string;
  }

  /** An open reconciliation case on the intent's current attempt (created when omitted). */
  async function reconciliationCase(options: { intentId: string; attemptId?: string; reason?: ReconciliationReason; amountToman?: number; kind?: "wallet_topup" | "order" }) {
    const amountToman = options.amountToman ?? 100_000;
    const attemptId = options.attemptId ?? (await attempt({ intentId: options.intentId, amountToman }));
    const rows = await q(
      `INSERT INTO payment_reconciliation_cases (payment_intent_id, payment_attempt_id, intent_kind, expected_amount_toman, reason)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [options.intentId, attemptId, options.kind ?? "wallet_topup", amountToman, options.reason ?? "unknown"],
    );
    return rows[0]!.id as string;
  }

  /** Posts one immutable ledger entry and moves the account's posted counter, like a settled credit or debit. */
  async function post(options: LedgerOptions) {
    keys += 1;
    const accountRow = (await q("SELECT user_id, posted_balance_toman FROM wallet_accounts WHERE id = $1", [options.accountId]))[0]!;
    const userId = accountRow.user_id as string;
    const balanceAfter = Number(accountRow.posted_balance_toman) + options.amountToman;
    let orderId: string | null = null;
    let paymentIntentId: string | null = null;
    let actorUserId: string | null = null;
    let reason: string | null = null;
    let orderNumber: number | null = null;
    if (options.type === "order_debit" || options.type === "refund_credit") {
      if (options.orderId) orderId = options.orderId;
      else {
        const created = await order(userId);
        orderId = created.id;
        orderNumber = created.orderNumber;
      }
    } else if (options.type === "adjustment") {
      actorUserId = options.actorUserId ?? (await user());
      reason = options.reason ?? "Goodwill adjustment";
    } else {
      paymentIntentId = options.paymentIntentId ?? (await intent({ userId, amountToman: options.amountToman, status: "settled" }));
    }
    const rows = await q(
      `INSERT INTO wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, order_id, payment_intent_id, actor_user_id, reason, idempotency_key, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [options.accountId, options.type, options.amountToman, balanceAfter, orderId, paymentIntentId, actorUserId, reason, `factory:${keys}:${randomUUID()}`, options.createdAt ?? new Date()],
    );
    await q("UPDATE wallet_accounts SET posted_balance_toman = $2 WHERE id = $1", [options.accountId, balanceAfter]);
    return { id: rows[0]!.id as string, orderId, orderNumber, paymentIntentId, actorUserId, reason };
  }

  /** An active hold of the amount for a pending order; moves the held counter. */
  async function hold(options: { accountId: string; amountToman: number; status?: "active" | "consumed" | "released" }) {
    const userId = (await q("SELECT user_id FROM wallet_accounts WHERE id = $1", [options.accountId]))[0]!.user_id as string;
    const { id: orderId } = await order(userId);
    const status = options.status ?? "active";
    const rows = await q("INSERT INTO wallet_holds (wallet_account_id, order_id, amount_toman, status, resolved_at) VALUES ($1,$2,$3,$4,$5) RETURNING id", [
      options.accountId,
      orderId,
      options.amountToman,
      status,
      status === "active" ? null : new Date(),
    ]);
    if (status === "active") await q("UPDATE wallet_accounts SET held_total_toman = held_total_toman + $2 WHERE id = $1", [options.accountId, options.amountToman]);
    return rows[0]!.id as string;
  }

  return { user, account, accountOf, order, intent, attempt, reconciliationCase, post, hold };
}
