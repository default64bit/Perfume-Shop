// @vitest-environment node
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bulkNoFundsBodySchema, reconciliationListQuerySchema, resolveBodySchema, type ReconciliationReason } from "../../shared/schemas/admin-reconciliation";
import { refundDestinationBodySchema } from "../../shared/schemas/refund-destination";
import type { PermissionKey } from "../../shared/constants/permissions";
import { tehranToday } from "../../shared/utils/tehran-time";
import { bulkNoFunds, classifyCaseSearch, getReconciliationCase, listReconciliationCases, requestReturnDetails, resolveReconciliationCase, revealCaseDestination } from "../../server/services/admin-reconciliation.service";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import { expireDueIntents } from "../../server/services/payment-expiry.service";
import { getProfileOrder } from "../../server/services/profile-orders.service";
import { getWallet, listWalletTransactions } from "../../server/services/wallet.service";
import { setReturnDestination } from "../../server/services/refund-destination.service";
import { parseFieldKeys } from "../../server/utils/field-encryption";
import type { AdminActor } from "../../server/services/authorization";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Payment reconciliation (admin-payment-reconciliation spec; matrix P1 to P12), on real PostgreSQL: the queue and its
// needs-review split, the resolutions by subject, the request for return details, the bulk close, and what the
// shopper sees. The service has no payment-provider dependency to call.
dbSuite("payment reconciliation", () => {
  const fx = useCatalogFixtures();
  const keys = parseFieldKeys({ key: randomBytes(32).toString("base64"), version: 1 });
  const SCRATCH = [
    "notification_outbox", "notifications", "admin_audit_events", "payment_reconciliation_cases", "payment_attempts", "payment_intents", "order_refunds", "refund_destinations",
    "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "order_cancellation_requests", "order_state_history", "order_items", "orders",
  ];
  const MEDIA = "https://media.test/perfume-public";
  const shared = createOrderFactory(fx.q);
  const IBAN = "IR062960000000100324200001";
  const HOLDER = "Sara Rad Holder";
  const ALL: PermissionKey[] = ["view-payment-reconciliation", "resolve-payment-reconciliation", "view-refund-destinations"];

  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });
  beforeEach(async () => {
    for (const key of ALL) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
  });

  const actorOf = (userId: string, permissions: PermissionKey[] = ALL): AdminActor => ({ userId, isSuper: false, permissions, has: (key) => permissions.includes(key) });
  const ctx = (actor: AdminActor) => ({ actorUserId: actor.userId, correlationId: "req-1" });
  const deps = () => ({ db: fx.db, keys });
  const admin = async (permissions?: PermissionKey[]) => actorOf(await shared.user(), permissions);

  const list = (query: Record<string, unknown> = {}) => listReconciliationCases(deps(), reconciliationListQuerySchema.parse(query));
  const open = (actor: AdminActor, caseId: string) => getReconciliationCase(deps(), actor, caseId);
  const resolve = (actor: AdminActor, caseId: string, body: Record<string, unknown>) => resolveReconciliationCase(deps(), actor, ctx(actor), caseId, resolveBodySchema.parse({ evidenceReference: "ZP-TXN-90210", reason: "Portal shows the payment", ...body }));
  const ask = (actor: AdminActor, caseId: string) => requestReturnDetails(deps(), actor, ctx(actor), caseId);
  const bulk = (actor: AdminActor, caseIds: string[], body: Record<string, unknown> = {}) => bulkNoFunds(deps(), actor, ctx(actor), bulkNoFundsBodySchema.parse({ caseIds, evidenceReference: "ZP-PORTAL-LIST", reason: "Nothing captured in the portal", ...body }));
  const submit = (userId: string, orderId: string, body: Record<string, unknown> = { kind: "iban", value: IBAN, holderName: HOLDER }) => setReturnDestination({ db: fx.db, userId, keys }, orderId, refundDestinationBodySchema.parse(body));
  const outbox = () => fx.q("SELECT event_key, tokens, recipient FROM notification_outbox ORDER BY created_at, id");
  const audit = () => fx.q("SELECT action, entity_type, entity_id, change_summary, reason FROM admin_audit_events ORDER BY created_at, id");
  const caseRow = async (caseId: string) => (await fx.q("SELECT status, resolution, resolved_by, confirmed_amount_toman::int AS confirmed_amount_toman, amount_mismatch_reason, wallet_ledger_entry_id, external_reference, transferred_on::text AS transferred_on, refund_destination_id, return_details_requested_at, evidence_reference, resolution_reason FROM payment_reconciliation_cases WHERE id = $1", [caseId]))[0];
  const items = () => fx.q("SELECT type, required_permission, resolved_at, tokens FROM notifications ORDER BY type, created_at");

  /** An ended top-up (expired by default) with a case on its attempt. */
  const topupCase = async (options: { reason?: ReconciliationReason; amountToman?: number; userId?: string; status?: "open" | "expired" | "settled"; openedAt?: Date } = {}) => {
    const userId = options.userId ?? (await shared.user());
    const amountToman = options.amountToman ?? 500_000;
    const status = options.status ?? "expired";
    const deadline = status === "open" ? new Date(Date.now() + 10 * 60_000) : new Date(Date.now() - 3_600_000);
    const intentId = (
      await fx.q("INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at, redirect_count) VALUES ('wallet_topup',$1,$2,'fa',$3,$4,1) RETURNING id", [userId, amountToman, status, deadline])
    )[0].id as string;
    const attemptId = await shared.attempt({ intentId, amountToman, status: "unknown" });
    const caseId = await shared.reconciliationCase({ intentId, attemptId, amountToman, kind: "wallet_topup", reason: options.reason ?? "late_success" });
    if (options.openedAt) await fx.q("UPDATE payment_reconciliation_cases SET opened_at = $2 WHERE id = $1", [caseId, options.openedAt]);
    return { caseId, userId, intentId, attemptId, amountToman };
  };
  /** An ended order (expired by default) whose redirected attempt has a case. */
  const orderCase = async (options: { reason?: ReconciliationReason; state?: "pending_payment" | "expired" | "cancelled" | "paid"; userId?: string; openedAt?: Date } = {}) => {
    const state = options.state ?? "expired";
    const order = await shared.order({ ...(options.userId ? { userId: options.userId } : {}), state });
    const intentId = await shared.orderIntent({ orderId: order.id, status: state === "pending_payment" ? "open" : state === "paid" ? "settled" : "expired" });
    const amountToman = order.payableTotalToman;
    const attemptId = await shared.attempt({ intentId, amountToman, status: state === "pending_payment" ? "redirected" : "superseded" });
    const caseId = await shared.reconciliationCase({ intentId, attemptId, amountToman, kind: "order", reason: options.reason ?? "late_success" });
    if (options.openedAt) await fx.q("UPDATE payment_reconciliation_cases SET opened_at = $2 WHERE id = $1", [caseId, options.openedAt]);
    return { caseId, order, userId: order.userId, intentId, attemptId, amountToman };
  };

  describe("the queue (P1)", () => {
    it("lists needs-review cases first and the likely-returned-automatically ones below, each oldest first, with the real counts", async () => {
      const reviewer = await admin();
      const old = new Date(Date.now() - 5 * 86_400_000);
      const low = await topupCase({ reason: "no_callback", openedAt: new Date(Date.now() - 9 * 86_400_000) });
      const newer = await topupCase({ reason: "unknown", openedAt: new Date(Date.now() - 1 * 86_400_000) });
      const older = await orderCase({ reason: "amount_mismatch", openedAt: old });
      const superseded = await orderCase({ reason: "superseded_success", openedAt: new Date(Date.now() - 8 * 86_400_000) });
      const page = await list();
      expect(page.items.map((row) => row.id)).toEqual([older.caseId, newer.caseId, low.caseId, superseded.caseId]);
      expect(page).toMatchObject({ total: 4, needsReviewCount: 2, lowRiskCount: 2, page: 1, pageSize: 20 });
      expect((await getNavCounts({ db: fx.db }, reviewer)).openReconciliationCases).toBe(2);
    });

    it("badges the menu only for an admin who may open the page", async () => {
      await topupCase({ reason: "unknown" });
      const outsider = await admin(["view-orders"]);
      expect((await getNavCounts({ db: fx.db }, outsider)).openReconciliationCases).toBeUndefined();
    });

    it("filters by case type and by subject, and lists resolved cases newest resolution first", async () => {
      const reviewer = await admin();
      const t = await topupCase({ reason: "late_success" });
      const o = await orderCase({ reason: "late_success" });
      const u = await topupCase({ reason: "unknown" });
      expect((await list({ type: "unknown" })).items.map((row) => row.id)).toEqual([u.caseId]);
      expect((await list({ subject: "order" })).items.map((row) => row.id)).toEqual([o.caseId]);
      expect((await list({ subject: "topup" })).items.map((row) => row.id).sort()).toEqual([t.caseId, u.caseId].sort());
      await resolve(reviewer, t.caseId, { resolution: "no_funds_received" });
      await resolve(reviewer, u.caseId, { resolution: "no_funds_received" });
      const resolved = await list({ tab: "resolved" });
      expect(resolved.items.map((row) => row.id)).toEqual([u.caseId, t.caseId]);
      expect(resolved.items[0]).toMatchObject({ resolution: "no_funds_received", resolvedByName: null, resolvedAt: expect.any(String) });
      expect(resolved.needsReviewCount).toBe(1);
    });

    it("paginates 20 to a page", async () => {
      for (let i = 0; i < 21; i += 1) await topupCase({ reason: "no_callback" });
      const first = await list();
      const second = await list({ page: 2 });
      expect(first.items).toHaveLength(20);
      expect(second.items).toHaveLength(1);
      expect(second.total).toBe(21);
    });

    it("describes each row: the order or top-up, the shopper, the amount, the authority and whether the subject is still live", async () => {
      const shopper = await shared.user();
      await fx.q("UPDATE users SET given_name = 'Sara', family_name = 'Rad' WHERE id = $1", [shopper]);
      const t = await topupCase({ userId: shopper, reason: "unknown" });
      const o = await orderCase({ reason: "late_success" });
      const live = await orderCase({ reason: "superseded_success", state: "pending_payment" });
      const rows = new Map((await list()).items.map((row) => [row.id, row]));
      expect(rows.get(t.caseId)).toMatchObject({ subject: { kind: "topup" }, customer: { userId: shopper, name: "Sara Rad", phone: expect.stringMatching(/^\+989/) }, expectedAmountToman: 500_000, subjectState: "expired", live: false, authority: expect.stringMatching(/^A/) });
      expect(rows.get(o.caseId)).toMatchObject({ subject: { kind: "order", orderId: o.order.id, orderNumber: o.order.orderNumber }, subjectState: "expired", live: false });
      expect(rows.get(live.caseId)).toMatchObject({ subjectState: "pending_payment", live: true });
    });
  });

  describe("search (P2)", () => {
    it("classifies the one box: a mobile, digits up to 9 as an order number, longer digits as ref_id, an authority, anything else nothing", () => {
      expect(classifyCaseSearch("09121234567")).toEqual({ kind: "phone", phoneE164: "+989121234567" });
      expect(classifyCaseSearch("۰۹۱۲۱۲۳۴۵۶۷")).toEqual({ kind: "phone", phoneE164: "+989121234567" });
      expect(classifyCaseSearch("100007")).toEqual({ kind: "order", orderNumber: 100007 });
      expect(classifyCaseSearch("۱۰۰۰۰۷")).toEqual({ kind: "order", orderNumber: 100007 });
      expect(classifyCaseSearch("123456789")).toEqual({ kind: "order", orderNumber: 123456789 });
      expect(classifyCaseSearch("1234567890123")).toEqual({ kind: "reference", providerReference: "1234567890123" });
      expect(classifyCaseSearch("A00000000000000000000000000123456789")).toEqual({ kind: "authority", authority: "A00000000000000000000000000123456789" });
      expect(classifyCaseSearch("hello there")).toEqual({ kind: "none" });
      expect(classifyCaseSearch("   ")).toBeUndefined();
      expect(classifyCaseSearch(undefined)).toBeUndefined();
    });

    it("finds a case by the shopper's phone, an order number, the provider ref_id and the exact authority", async () => {
      const a = await topupCase({ reason: "unknown" });
      const b = await orderCase({ reason: "late_success" });
      await fx.q("UPDATE payment_attempts SET provider_reference = '123456789012' WHERE id = $1", [a.attemptId]);
      const phoneOfA = (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [a.userId]))[0].phone_e164 as string;
      const authorityOfB = (await fx.q("SELECT authority FROM payment_attempts WHERE id = $1", [b.attemptId]))[0].authority as string;
      const ids = async (q: string) => (await list({ q })).items.map((row) => row.id);
      expect(await ids(phoneOfA)).toEqual([a.caseId]);
      expect(await ids(`0${phoneOfA.slice(3)}`)).toEqual([a.caseId]);
      expect(await ids(String(b.order.orderNumber))).toEqual([b.caseId]);
      expect(await ids("123456789012")).toEqual([a.caseId]);
      expect(await ids(authorityOfB)).toEqual([b.caseId]);
      expect(await ids(authorityOfB.slice(0, -1))).toEqual([]);
      expect(await ids("nobody here")).toEqual([]);
    });
  });

  describe("crediting a top-up (P3)", () => {
    it("posts one late_topup_credit with key reconciliation:<caseId> for the confirmed amount and closes the case", async () => {
      const reviewer = await admin();
      const t = await topupCase({ reason: "late_success" });
      const result = await resolve(reviewer, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 500_000 });
      expect(result).toEqual({ id: t.caseId, status: "resolved", resolution: "wallet_credit", confirmedAmountToman: 500_000 });
      const [entry] = await fx.q("SELECT type, amount_toman::int AS amount_toman, balance_after_toman::int AS balance_after_toman, idempotency_key, payment_intent_id, actor_user_id FROM wallet_ledger_entries");
      expect(entry).toMatchObject({ type: "late_topup_credit", amount_toman: 500_000, balance_after_toman: 500_000, idempotency_key: `reconciliation:${t.caseId}`, payment_intent_id: t.intentId, actor_user_id: reviewer.userId });
      expect((await fx.q("SELECT posted_balance_toman::int AS posted_balance_toman FROM wallet_accounts WHERE user_id = $1", [t.userId]))[0].posted_balance_toman).toBe(500_000);
      expect(await caseRow(t.caseId)).toMatchObject({ status: "resolved", resolution: "wallet_credit", resolved_by: reviewer.userId, confirmed_amount_toman: 500_000, amount_mismatch_reason: null, evidence_reference: "ZP-TXN-90210", resolution_reason: "Portal shows the payment" });
      expect(await outbox()).toEqual([]);
      expect((await listWalletTransactions({ db: fx.db, userId: t.userId })).items.map((row) => row.type)).toEqual(["late_topup_credit"]);
    });

    it("credits exactly the confirmed amount when the portal shows a different one, and needs a mismatch reason (500,000 expected, 480,000 received)", async () => {
      const reviewer = await admin();
      const t = await topupCase({ reason: "amount_mismatch" });
      await expect(resolve(reviewer, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 480_000 })).rejects.toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { amountMismatchReason: ["required"] } } });
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toHaveLength(0);
      await resolve(reviewer, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 480_000, amountMismatchReason: "The bank deducted a fee" });
      expect((await fx.q("SELECT amount_toman::int AS amount_toman FROM wallet_ledger_entries"))[0].amount_toman).toBe(480_000);
      expect(await caseRow(t.caseId)).toMatchObject({ confirmed_amount_toman: 480_000, amount_mismatch_reason: "The bank deducted a fee" });
      const [event] = (await audit()).filter((row) => row.action === "reconciliation.resolve");
      expect(event).toMatchObject({ entity_type: "payment_reconciliation_case", entity_id: t.caseId, reason: "Portal shows the payment", change_summary: { resolution: "wallet_credit", expectedAmountToman: 500_000, confirmedAmountToman: 480_000, evidenceReference: "ZP-TXN-90210", amountMismatchReason: "The bank deducted a fee" } });
    });

    it("resolves the needs-review item and raises no SMS", async () => {
      const reviewer = await admin();
      const t = await topupCase({ reason: "unknown" });
      await fx.db.transaction(async (tx) => {
        const { raiseCaseAttention } = await import("../../server/services/reconciliation-attention.service");
        await raiseCaseAttention(tx, { id: t.caseId, reason: "unknown", expectedAmountToman: 500_000 });
      });
      expect((await items())[0]).toMatchObject({ type: "reconciliation.needs_review", resolved_at: null });
      await resolve(reviewer, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 500_000 });
      expect((await items())[0].resolved_at).not.toBeNull();
      expect(await outbox()).toEqual([]);
    });

    it("refuses a second credit for a top-up that already has one", async () => {
      const reviewer = await admin();
      const t = await topupCase({ reason: "duplicate_success" });
      const accountId = (await fx.q("INSERT INTO wallet_accounts (user_id, posted_balance_toman) VALUES ($1, 500000) RETURNING id", [t.userId]))[0].id as string;
      await fx.q("INSERT INTO wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, payment_intent_id, idempotency_key) VALUES ($1,'topup_credit',500000,500000,$2,$3)", [accountId, t.intentId, `topup:${t.intentId}`]);
      await expect(resolve(reviewer, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 500_000 })).rejects.toMatchObject({ data: { code: "validation_failed", fieldErrors: { resolution: ["already_credited"] } } });
      expect((await caseRow(t.caseId)).status).toBe("open");
    });
  });

  describe("returning money for an order (P4, P9)", () => {
    it("asks the shopper for return details: sets the column, texts them once and shows Add return details in their dialog", async () => {
      const reviewer = await admin();
      const o = await orderCase({ reason: "late_success" });
      expect((await getProfileOrder({ db: fx.db, mediaBaseUrl: MEDIA, userId: o.userId, orderId: o.order.id })).flags).toMatchObject({ needsReturnDestination: false });
      const result = await ask(reviewer, o.caseId);
      expect(result.id).toBe(o.caseId);
      expect((await caseRow(o.caseId)).return_details_requested_at).not.toBeNull();
      expect(await outbox()).toEqual([{ event_key: "order.refund_details_needed", tokens: [expect.any(String)], recipient: "+989120000000" }]);
      expect((await audit()).map((row) => row.action)).toEqual(["reconciliation.request_return_details"]);
      const dialog = await getProfileOrder({ db: fx.db, mediaBaseUrl: MEDIA, userId: o.userId, orderId: o.order.id });
      expect(dialog.flags).toMatchObject({ needsReturnDestination: true, canChangeReturnDestination: false });
      expect(dialog.returnDetails).toEqual({ amountToman: o.amountToman, destination: null });
      // A repeat answers the first request and writes nothing more.
      expect(await ask(reviewer, o.caseId)).toEqual(result);
      expect(await outbox()).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
    });

    it("keeps Return to customer unavailable until the shopper added details (409 refund_destination_missing)", async () => {
      const reviewer = await admin();
      const o = await orderCase();
      const body = { resolution: "manual_return", confirmedAmountToman: o.amountToman, externalReference: "BANK-REF-77", transferredOn: tehranToday() };
      await expect(resolve(reviewer, o.caseId, body)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_missing" } });
      await ask(reviewer, o.caseId);
      await expect(resolve(reviewer, o.caseId, body)).rejects.toMatchObject({ data: { code: "refund_destination_missing" } });
      expect((await caseRow(o.caseId)).status).toBe("open");
    });

    it("stores the shopper's details like a refund's, points the case at the latest row and raises the details-added item once", async () => {
      const reviewer = await admin();
      const o = await orderCase();
      await expect(submit(o.userId, o.order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_not_needed" } });
      await ask(reviewer, o.caseId);
      const ack = await submit(o.userId, o.order.id);
      expect(ack).toEqual({ kind: "iban", addedAt: expect.any(String) });
      await submit(o.userId, o.order.id, { kind: "card", value: "4539578763621486", holderName: HOLDER });
      const rows = await fx.q("SELECT id, kind FROM refund_destinations ORDER BY created_at, id");
      expect(rows.map((row) => row.kind)).toEqual(["iban", "card"]);
      expect((await caseRow(o.caseId)).refund_destination_id).toBe(rows[1]!.id);
      expect((await items()).map((row) => [row.type, row.required_permission])).toEqual([["refund.details_added", "resolve-payment-reconciliation"]]);
      const dialog = await getProfileOrder({ db: fx.db, mediaBaseUrl: MEDIA, userId: o.userId, orderId: o.order.id });
      expect(dialog.returnDetails).toEqual({ amountToman: o.amountToman, destination: { kind: "card", addedAt: expect.any(String) } });
      expect(dialog.flags).toMatchObject({ needsReturnDestination: false, canChangeReturnDestination: true });
      expect(JSON.stringify(dialog)).not.toContain(IBAN);
      expect(await outbox()).toHaveLength(1);
    });

    it("keeps another shopper's order out of reach (404)", async () => {
      const o = await orderCase();
      const stranger = await shared.user();
      await expect(submit(stranger, o.order.id)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("records the return: the order state never changes, the shopper's Transactions gain 'Returned by the shop' and the refund-completed SMS goes out", async () => {
      const reviewer = await admin();
      const o = await orderCase({ reason: "late_success" });
      await ask(reviewer, o.caseId);
      await submit(o.userId, o.order.id);
      const before = (await fx.q("SELECT state FROM orders WHERE id = $1", [o.order.id]))[0].state;
      const result = await resolve(reviewer, o.caseId, { resolution: "manual_return", confirmedAmountToman: o.amountToman, externalReference: " BANK-REF-77 ", transferredOn: tehranToday() });
      expect(result).toMatchObject({ resolution: "manual_return", confirmedAmountToman: o.amountToman });
      expect((await fx.q("SELECT state FROM orders WHERE id = $1", [o.order.id]))[0].state).toBe(before);
      expect(await caseRow(o.caseId)).toMatchObject({ status: "resolved", resolution: "manual_return", external_reference: "BANK-REF-77", transferred_on: tehranToday(), confirmed_amount_toman: o.amountToman });
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toHaveLength(0);
      const messages = await outbox();
      expect(messages.map((row) => row.event_key)).toEqual(["order.refund_details_needed", "order.refund_completed"]);
      const dialog = await getProfileOrder({ db: fx.db, mediaBaseUrl: MEDIA, userId: o.userId, orderId: o.order.id });
      expect(dialog.transactions.filter((row) => row.kind === "return")).toEqual([{ kind: "return", amountToman: o.amountToman, at: expect.any(String), reference: "BANK-REF-77" }]);
      expect(dialog.returnDetails).toBeNull();
      expect(dialog.flags).toMatchObject({ needsReturnDestination: false, canChangeReturnDestination: false });
      const [event] = (await audit()).filter((row) => row.action === "reconciliation.resolve");
      expect(JSON.stringify(event)).not.toContain(IBAN);
      expect(JSON.stringify(event)).not.toContain(HOLDER);
      expect((await submit(o.userId, o.order.id).catch((error: { data: { code: string } }) => error.data.code))).toBe("refund_destination_not_needed");
    });

    it("returns a different confirmed amount only with a mismatch reason, and checks the transfer day (not future, not before the case opened)", async () => {
      const reviewer = await admin();
      const o = await orderCase({ openedAt: new Date(Date.now() - 3 * 86_400_000) });
      await ask(reviewer, o.caseId);
      await submit(o.userId, o.order.id);
      const base = { resolution: "manual_return", externalReference: "BANK-1" };
      await expect(resolve(reviewer, o.caseId, { ...base, confirmedAmountToman: o.amountToman - 10, transferredOn: tehranToday() })).rejects.toMatchObject({ data: { fieldErrors: { amountMismatchReason: ["required"] } } });
      const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      await expect(resolve(reviewer, o.caseId, { ...base, confirmedAmountToman: o.amountToman, transferredOn: tomorrow })).rejects.toMatchObject({ data: { fieldErrors: { transferredOn: ["in_future"] } } });
      await expect(resolve(reviewer, o.caseId, { ...base, confirmedAmountToman: o.amountToman, transferredOn: "2020-01-01" })).rejects.toMatchObject({ data: { fieldErrors: { transferredOn: ["before_opened"] } } });
      await resolve(reviewer, o.caseId, { ...base, confirmedAmountToman: o.amountToman - 10, amountMismatchReason: "Bank fee kept", transferredOn: tehranToday() });
      expect(await caseRow(o.caseId)).toMatchObject({ confirmed_amount_toman: o.amountToman - 10, amount_mismatch_reason: "Bank fee kept" });
    });

    it("lets a reveal show the return destination, audited without the value", async () => {
      const reviewer = await admin();
      const o = await orderCase();
      await expect(revealCaseDestination(deps(), reviewer, ctx(reviewer), o.caseId)).rejects.toMatchObject({ data: { code: "refund_destination_missing" } });
      await ask(reviewer, o.caseId);
      await submit(o.userId, o.order.id);
      expect((await open(reviewer, o.caseId)).canReveal).toBe(true);
      await expect(revealCaseDestination(deps(), await admin(["view-payment-reconciliation"]), ctx(reviewer), o.caseId)).rejects.toMatchObject({ statusCode: 403 });
      expect(await revealCaseDestination(deps(), reviewer, ctx(reviewer), o.caseId)).toEqual({ kind: "iban", value: IBAN, holderName: HOLDER });
      const reveal = (await audit()).filter((row) => row.action === "refund_destination.reveal");
      expect(reveal).toHaveLength(1);
      expect(reveal[0]).toMatchObject({ entity_type: "refund_destination", change_summary: { caseId: o.caseId, orderId: o.order.id } });
      expect(JSON.stringify(reveal)).not.toContain(IBAN);
      expect((await open(await admin(["view-payment-reconciliation"]), o.caseId)).canReveal).toBe(false);
    });
  });

  describe("no money received (P5)", () => {
    it("closes a top-up case: the Under review row disappears and nothing moves", async () => {
      const reviewer = await admin();
      const t = await topupCase({ reason: "unknown" });
      const wallet = () => getWallet({ db: fx.db, userId: t.userId, now: () => new Date(), topupLimits: { minToman: 1000, maxToman: 100_000_000 } });
      expect((await wallet()).pendingTopups.map((row) => row.state)).toEqual(["under_review"]);
      await resolve(reviewer, t.caseId, { resolution: "no_funds_received" });
      expect((await wallet()).pendingTopups).toEqual([]);
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toHaveLength(0);
      expect(await caseRow(t.caseId)).toMatchObject({ status: "resolved", resolution: "no_funds_received", confirmed_amount_toman: null, wallet_ledger_entry_id: null });
      expect(await outbox()).toEqual([]);
    });

    it("turns an order's Under review label into Not paid", async () => {
      const reviewer = await admin();
      const order = await shared.order({ state: "expired" });
      const intentId = await shared.orderIntent({ orderId: order.id, status: "expired" });
      const attemptId = await shared.attempt({ intentId, amountToman: order.payableTotalToman, status: "unknown" });
      const caseId = await shared.reconciliationCase({ intentId, attemptId, amountToman: order.payableTotalToman, kind: "order", reason: "unknown" });
      await resolve(reviewer, caseId, { resolution: "no_funds_received" });
      expect((await getProfileOrder({ db: fx.db, mediaBaseUrl: MEDIA, userId: order.userId, orderId: order.id })).paymentLabel).toBe("not_paid");
    });
  });

  describe("a live subject (P6)", () => {
    it("refuses to resolve while an order awaits payment or a top-up is open, naming the deadline", async () => {
      const reviewer = await admin();
      const o = await orderCase({ state: "pending_payment", reason: "superseded_success" });
      const t = await topupCase({ status: "open", reason: "late_success" });
      for (const id of [o.caseId, t.caseId]) {
        await expect(resolve(reviewer, id, { resolution: "no_funds_received" })).rejects.toMatchObject({ statusCode: 409, data: { code: "case_subject_live", deadlineAt: expect.any(String) } });
      }
      await expect(ask(reviewer, o.caseId)).rejects.toMatchObject({ data: { code: "case_subject_live" } });
      expect((await open(reviewer, o.caseId)).subject).toMatchObject({ kind: "order", live: true, deadlineAt: expect.any(String) });
      expect((await caseRow(o.caseId)).status).toBe("open");
    });

    it("resolves once the order has ended", async () => {
      const reviewer = await admin();
      const o = await orderCase({ state: "pending_payment", reason: "superseded_success" });
      await fx.q("UPDATE orders SET state = 'cancelled' WHERE id = $1", [o.order.id]);
      await expect(resolve(reviewer, o.caseId, { resolution: "no_funds_received" })).resolves.toMatchObject({ status: "resolved" });
    });
  });

  describe("resolving twice or in parallel (P7)", () => {
    it("answers 409 case_already_resolved with who resolved it and when, and credits once", async () => {
      const reviewer = await admin();
      const other = await admin();
      await fx.q("UPDATE users SET given_name = 'Mina', family_name = 'Ahmadi' WHERE id = $1", [reviewer.userId]);
      const t = await topupCase();
      await resolve(reviewer, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 500_000 });
      await expect(resolve(other, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 500_000 })).rejects.toMatchObject({
        statusCode: 409,
        data: { code: "case_already_resolved", current: { resolution: "wallet_credit", resolvedByName: "Mina Ahmadi", resolvedAt: expect.any(String) } },
      });
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toHaveLength(1);
      expect((await audit()).filter((row) => row.action === "reconciliation.resolve")).toHaveLength(1);
    });

    it("posts one credit when two admins submit at the same time", async () => {
      const [a, b, c] = [await admin(), await admin(), await admin()];
      const t = await topupCase();
      const outcomes = await Promise.allSettled([a, b, c].map((who) => resolve(who, t.caseId, { resolution: "wallet_credit", confirmedAmountToman: 500_000 })));
      expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
      for (const outcome of outcomes) if (outcome.status === "rejected") expect(outcome.reason).toMatchObject({ data: { code: "case_already_resolved" } });
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toHaveLength(1);
      expect((await fx.q("SELECT posted_balance_toman::int AS posted_balance_toman FROM wallet_accounts WHERE user_id = $1", [t.userId]))[0].posted_balance_toman).toBe(500_000);
    });
  });

  describe("bulk no money received (P8)", () => {
    it("closes low-risk cases all at once with one audit event per case", async () => {
      const reviewer = await admin();
      const a = await topupCase({ reason: "no_callback" });
      const b = await orderCase({ reason: "superseded_success" });
      const c = await orderCase({ reason: "no_callback", state: "cancelled" });
      const result = await bulk(reviewer, [a.caseId, b.caseId, c.caseId]);
      expect([...result.resolved].sort()).toEqual([a.caseId, b.caseId, c.caseId].sort());
      for (const id of result.resolved) expect(await caseRow(id)).toMatchObject({ status: "resolved", resolution: "no_funds_received", evidence_reference: "ZP-PORTAL-LIST", resolution_reason: "Nothing captured in the portal", resolved_by: reviewer.userId });
      const events = (await audit()).filter((row) => row.action === "reconciliation.resolve");
      expect(events.map((row) => row.entity_id).sort()).toEqual([a.caseId, b.caseId, c.caseId].sort());
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toHaveLength(0);
      expect((await list()).total).toBe(0);
    });

    it("rejects the whole batch for a case that needs review, naming it, and changes nothing", async () => {
      const reviewer = await admin();
      const ok = await topupCase({ reason: "no_callback" });
      const risky = await topupCase({ reason: "unknown" });
      await expect(bulk(reviewer, [ok.caseId, risky.caseId])).rejects.toMatchObject({ statusCode: 422, data: { code: "case_not_low_risk", caseId: risky.caseId } });
      expect((await caseRow(ok.caseId)).status).toBe("open");
      expect(await audit()).toEqual([]);
    });

    it("rejects the whole batch for a resolved case, a live one, an unknown id and the admin's own case", async () => {
      const reviewer = await admin();
      const ok = await topupCase({ reason: "no_callback" });
      const done = await topupCase({ reason: "no_callback" });
      await resolve(reviewer, done.caseId, { resolution: "no_funds_received" });
      await expect(bulk(reviewer, [ok.caseId, done.caseId])).rejects.toMatchObject({ statusCode: 409, data: { code: "case_already_resolved", caseId: done.caseId } });
      const live = await orderCase({ state: "pending_payment", reason: "superseded_success" });
      await expect(bulk(reviewer, [ok.caseId, live.caseId])).rejects.toMatchObject({ statusCode: 409, data: { code: "case_subject_live", caseId: live.caseId } });
      const missing = randomUUID();
      await expect(bulk(reviewer, [ok.caseId, missing])).rejects.toMatchObject({ statusCode: 404, data: { caseId: missing } });
      const mine = await topupCase({ reason: "no_callback", userId: reviewer.userId });
      await expect(bulk(reviewer, [ok.caseId, mine.caseId])).rejects.toMatchObject({ statusCode: 403, data: { code: "own_case" } });
      expect((await caseRow(ok.caseId)).status).toBe("open");
      expect((await audit()).filter((row) => row.action === "reconciliation.resolve")).toHaveLength(1);
    });

    it("needs the resolve permission", async () => {
      const viewer = await admin(["view-payment-reconciliation"]);
      const a = await topupCase({ reason: "no_callback" });
      await expect(bulk(viewer, [a.caseId])).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("own account (P10)", () => {
    it("refuses to resolve or ask about a case on the admin's own payment, super included", async () => {
      const reviewer = await admin();
      const sup = { ...reviewer, isSuper: true };
      const mine = await orderCase({ userId: reviewer.userId });
      const myTopup = await topupCase({ userId: reviewer.userId });
      for (const call of [() => resolve(sup, mine.caseId, { resolution: "no_funds_received" }), () => ask(sup, mine.caseId), () => resolve(reviewer, myTopup.caseId, { resolution: "no_funds_received" })]) {
        await expect(call()).rejects.toMatchObject({ statusCode: 403, data: { code: "own_case" } });
      }
      expect((await open(sup, mine.caseId)).ownCase).toBe(true);
    });
  });

  describe("provider calls (P11)", () => {
    it("never reach the payment provider from the reconciliation modules", () => {
      for (const file of ["server/services/admin-reconciliation.service.ts", "server/repositories/reconciliation-cases.repository.ts", "server/services/reconciliation-attention.service.ts"]) {
        const source = readFileSync(file, "utf8");
        expect(source, file).not.toMatch(/payments\/(zarinpal|provider|index|types)/);
        expect(source, file).not.toMatch(/\.(verify|initiate|inquiry|unVerified)\(/i);
      }
    });
  });

  describe("the wrong resolution for a subject (P12)", () => {
    it("refuses a wallet credit on an order and a manual return on a top-up", async () => {
      const reviewer = await admin();
      const o = await orderCase();
      const t = await topupCase();
      await expect(resolve(reviewer, o.caseId, { resolution: "wallet_credit", confirmedAmountToman: 1000 })).rejects.toMatchObject({ data: { fieldErrors: { resolution: ["not_allowed_for_subject"] } } });
      await expect(resolve(reviewer, t.caseId, { resolution: "manual_return", confirmedAmountToman: 1000, externalReference: "B-1", transferredOn: tehranToday() })).rejects.toMatchObject({ data: { fieldErrors: { resolution: ["not_allowed_for_subject"] } } });
      await expect(ask(reviewer, t.caseId)).rejects.toMatchObject({ data: { fieldErrors: { case: ["order_only"] } } });
    });

    it("is also enforced by the database: a credit on an order case, a return without destination or reference", async () => {
      const o = await orderCase();
      const t = await topupCase();
      const resolveRaw = (id: string, set: string) => fx.q(`UPDATE payment_reconciliation_cases SET status = 'resolved', resolved_by = (SELECT id FROM users LIMIT 1), resolved_at = now(), evidence_reference = 'e', resolution_reason = 'reason', ${set} WHERE id = $1`, [id]);
      await expect(resolveRaw(o.caseId, "resolution = 'wallet_credit', confirmed_amount_toman = 5")).rejects.toThrow();
      await expect(resolveRaw(o.caseId, "resolution = 'manual_return', confirmed_amount_toman = 5, external_reference = 'x'")).rejects.toThrow();
      await expect(resolveRaw(t.caseId, "resolution = 'manual_return', confirmed_amount_toman = 5, external_reference = 'x'")).rejects.toThrow();
    });
  });

  describe("the Sheet's data", () => {
    it("shows the attempt's facts, the subject, the other cases on the intent and the recorded resolution", async () => {
      const reviewer = await admin();
      const t = await topupCase({ reason: "late_success" });
      await fx.q("UPDATE payment_attempts SET provider_reference = '555', redirected_at = now() - interval '2 hours', callback_received_at = now() - interval '1 hour', verification_started_at = now() - interval '59 minutes', safe_response_code = 'verified' WHERE id = $1", [t.attemptId]);
      const sibling = await shared.attempt({ intentId: t.intentId, amountToman: t.amountToman, status: "superseded", sequence: 2 });
      const siblingCase = await shared.reconciliationCase({ intentId: t.intentId, attemptId: sibling, amountToman: t.amountToman, kind: "wallet_topup", reason: "superseded_success" });
      const detail = await open(reviewer, t.caseId);
      expect(detail).toMatchObject({
        id: t.caseId,
        reason: "late_success",
        status: "open",
        expectedAmountToman: 500_000,
        attempt: { providerReference: "555", status: "unknown", safeResponseCode: "verified", redirectedAt: expect.any(String), callbackReceivedAt: expect.any(String), verificationStartedAt: expect.any(String), verifiedAt: null },
        subject: { kind: "topup", state: "expired", amountToman: 500_000, live: false },
        otherCases: [{ id: siblingCase, reason: "superseded_success", status: "open" }],
        resolution: null,
        returnDetails: null,
        canResolve: true,
        ownCase: false,
        canReveal: false,
      });
      await resolve(reviewer, t.caseId, { resolution: "no_funds_received" });
      expect((await open(reviewer, t.caseId)).resolution).toMatchObject({ resolution: "no_funds_received", evidenceReference: "ZP-TXN-90210", reason: "Portal shows the payment", confirmedAmountToman: null });
    });

    it("answers 404 for an unknown or malformed id, so the page can say the case doesn't exist", async () => {
      const reviewer = await admin();
      await expect(open(reviewer, randomUUID())).rejects.toMatchObject({ statusCode: 404 });
      await expect(open(reviewer, "not-an-id")).rejects.toMatchObject({ statusCode: 404 });
    });

    it("shows an order case with its number, state and payable total", async () => {
      const reviewer = await admin();
      const o = await orderCase({ reason: "duplicate_success", state: "paid" });
      expect(await open(reviewer, o.caseId)).toMatchObject({ subject: { kind: "order", orderId: o.order.id, orderNumber: o.order.orderNumber, state: "paid", payableTotalToman: o.amountToman, live: false } });
    });
  });

  describe("when a case opens", () => {
    it("raises the needs-review item for an unknown case and none for a no_callback one, when expiry opens them", async () => {
      const userId = await shared.user();
      const past = new Date(Date.now() - 3 * 3_600_000);
      const make = async (verificationStarted: boolean) => {
        const intentId = (await fx.q("INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at, redirect_count, created_at) VALUES ('wallet_topup',$1,250000,'fa','open',$2,1,$3) RETURNING id", [userId, past, new Date(past.getTime() - 900_000)]))[0].id as string;
        const attemptId = await shared.attempt({ intentId, amountToman: 250_000, status: "redirected" });
        await fx.q("UPDATE payment_attempts SET redirected_at = $2, verification_started_at = $3 WHERE id = $1", [attemptId, past, verificationStarted ? past : null]);
        return attemptId;
      };
      const unknownAttempt = await make(true);
      const quietAttempt = await make(false);
      await expireDueIntents({ db: fx.db, now: () => new Date() });
      const cases = await fx.q("SELECT id, payment_attempt_id, reason FROM payment_reconciliation_cases");
      const unknown = cases.find((row) => row.payment_attempt_id === unknownAttempt)!;
      expect(unknown.reason).toBe("unknown");
      expect(cases.find((row) => row.payment_attempt_id === quietAttempt)!.reason).toBe("no_callback");
      const raised = await fx.q("SELECT type, required_permission, source_entity_id, tokens, dedupe_key FROM notifications");
      expect(raised).toEqual([{ type: "reconciliation.needs_review", required_permission: "resolve-payment-reconciliation", source_entity_id: unknown.id, tokens: ["unknown", "250000"], dedupe_key: `attention:case:${unknown.id}` }]);
    });

    it("excludes uncertain Zibal no_callback and superseded_success cases from bulk dismissal and counts them as needs-review", async () => {
      const reviewer = await admin();
      const userId = await shared.user();
      const past = new Date(Date.now() - 3 * 3_600_000);
      const intentId = (await fx.q("INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at, redirect_count, created_at) VALUES ('wallet_topup',$1,250000,'fa','open',$2,1,$3) RETURNING id", [userId, past, new Date(past.getTime() - 900_000)]))[0].id as string;
      const attemptId = await shared.attempt({ intentId, amountToman: 250_000, status: "redirected" });
      await fx.q("UPDATE payment_attempts SET provider = 'zibal', redirected_at = $2 WHERE id = $1", [attemptId, past]);

      await expireDueIntents({ db: fx.db, now: () => new Date() });
      const [zibalCase] = await fx.q("SELECT id, reason FROM payment_reconciliation_cases WHERE payment_attempt_id = $1", [attemptId]);
      expect(zibalCase.reason).toBe("no_callback");

      // Listed as needs-review (not low-risk) and raises admin attention
      const listed = await listReconciliationCases({ db: fx.db }, { tab: "open", subject: "all", page: 1 });
      expect(listed.needsReviewCount).toBe(1);
      expect(listed.lowRiskCount).toBe(0);
      expect(listed.items[0]).toMatchObject({ id: zibalCase.id, provider: "zibal", reason: "no_callback" });

      // Bulk dismissal refuses the Zibal case with 409 case_not_low_risk
      await expect(
        bulkNoFunds(
          { db: fx.db },
          reviewer,
          auditContext(reviewer),
          { caseIds: [zibalCase.id], evidenceReference: "ZB-CHECK", reason: "Attempted bulk close" },
        ),
      ).rejects.toMatchObject({ statusCode: 409, data: { code: "case_not_low_risk", caseId: zibalCase.id } });

      // Individual audited resolution still works once with merchant evidence
      await resolve(reviewer, zibalCase.id, { resolution: "wallet_credit", confirmedAmountToman: 250_000 });
      await expect(resolve(reviewer, zibalCase.id, { resolution: "wallet_credit", confirmedAmountToman: 250_000 })).rejects.toMatchObject({ statusCode: 409, data: { code: "case_already_resolved" } });
    });
  });
});
