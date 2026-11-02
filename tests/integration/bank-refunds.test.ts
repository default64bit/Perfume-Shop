// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordTransferBodySchema, refundBodySchema } from "../../shared/schemas/admin-refunds";
import { refundDestinationBodySchema } from "../../shared/schemas/refund-destination";
import type { PermissionKey } from "../../shared/constants/permissions";
import { tehranToday } from "../../shared/utils/tehran-time";
import { getAdminOrderDetail } from "../../server/services/admin-order-detail.service";
import { recordRefundTransfer, refundOrder, revealRefundDestination, switchRefundToWallet } from "../../server/services/admin-refunds.service";
import { getProfileOrder } from "../../server/services/profile-orders.service";
import { setRefundDestination } from "../../server/services/refund-destination.service";
import { decryptField, parseFieldKeys } from "../../server/utils/field-encryption";
import { recordAdminAttempt } from "../../server/services/admin-audit.service";
import { toApiErrorBody } from "../../server/utils/api-error";
import { attemptFromRefusal } from "../../server/utils/admin-attempts";
import { recordNotificationEvent } from "../../server/services/notification-events.service";
import type { AdminActor } from "../../server/services/authorization";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Bank-transfer refunds (refunds spec "Bank transfer", "Refund details form", "Encryption and reveal"; matrix R2 to
// R8), on real PostgreSQL: the shopper's details, their encrypted storage, the audited reveal, the recorded
// transfer and the switch to the wallet, and that no destination value ever reaches the outbox, audit or errors.
dbSuite("bank-transfer refunds", () => {
  const fx = useCatalogFixtures();
  const MEDIA = "https://media.test/perfume-public";
  const keys = parseFieldKeys({ key: randomBytes(32).toString("base64"), version: 1 });
  const SCRATCH = ["notification_outbox", "notifications", "admin_audit_events", "order_refunds", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "order_cancellation_requests", "order_state_history", "order_items", "orders"];
  const shared = createOrderFactory(fx.q);
  const IBAN = "IR062960000000100324200001";
  const CARD = "4539578763621486";
  const HOLDER = "Sara Rad Holder";

  beforeEach(async () => {
    for (const key of ["issue-refunds", "view-orders", "view-refund-destinations"]) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
  });
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actorOf = (userId: string, permissions: PermissionKey[] = ["view-orders", "issue-refunds", "view-refund-destinations"]): AdminActor => ({ userId, isSuper: false, permissions, has: (key) => permissions.includes(key) });
  const ctx = (actor: AdminActor) => ({ actorUserId: actor.userId, correlationId: "req-1" });
  const deps = () => ({ db: fx.db, mediaBaseUrl: MEDIA, keys });
  const choose = (actor: AdminActor, orderId: string, method: "wallet" | "bank_transfer" = "bank_transfer") => refundOrder(deps(), actor, ctx(actor), orderId, refundBodySchema.parse({ method, expectedState: "cancelled" }));
  const submit = (userId: string, orderId: string, body: Record<string, unknown> = { kind: "iban", value: IBAN, holderName: HOLDER }) => setRefundDestination({ db: fx.db, userId, keys }, orderId, refundDestinationBodySchema.parse(body));
  const record = (actor: AdminActor, orderId: string, body: Record<string, unknown> = { externalReference: "BANK-REF-77", transferredOn: tehranToday() }) => recordRefundTransfer(deps(), actor, ctx(actor), orderId, recordTransferBodySchema.parse(body));
  const reveal = (actor: AdminActor, orderId: string) => revealRefundDestination(deps(), actor, ctx(actor), orderId);
  const switchToWallet = (actor: AdminActor, orderId: string) => switchRefundToWallet(deps(), actor, ctx(actor), orderId);
  const outbox = () => fx.q("SELECT event_key, tokens, recipient FROM notification_outbox ORDER BY created_at, id");
  const audit = () => fx.q("SELECT action, entity_type, entity_id, change_summary, reason FROM admin_audit_events ORDER BY created_at, id");
  const stateOf = async (orderId: string) => (await fx.q("SELECT state FROM orders WHERE id = $1", [orderId]))[0].state as string;
  const refundRow = async (orderId: string) => (await fx.q("SELECT id, method, refund_destination_id, completed_by, completed_at, external_reference, transferred_on::text AS transferred_on, wallet_ledger_entry_id FROM order_refunds WHERE order_id = $1", [orderId]))[0];
  const detailOf = (actor: AdminActor, orderId: string) => getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, actor, orderId);

  const setup = async () => {
    const buyer = await shared.user();
    const order = await shared.order({ userId: buyer, state: "cancelled", paidAt: new Date() });
    const admin = actorOf(await shared.user());
    await fx.db.transaction((tx) => recordNotificationEvent(tx, { kind: "attention", type: "refund.awaiting_completion", ids: { orderId: order.id }, tokens: { orderNumber: order.orderNumber, amount: order.payableTotalToman } }));
    return { buyer, order, admin };
  };
  /** Bank transfer chosen and details added. */
  const withDetails = async () => {
    const s = await setup();
    await choose(s.admin, s.order.id);
    await submit(s.buyer, s.order.id);
    return s;
  };

  describe("the shopper's details (R5, R6)", () => {
    it("stores the destination only as an envelope bound to its row and owner, and answers with the kind and date, never the value", async () => {
      const { buyer, order, admin } = await setup();
      await choose(admin, order.id);
      const ack = await submit(buyer, order.id);
      expect(ack).toEqual({ kind: "iban", addedAt: expect.any(String) });
      expect(JSON.stringify(ack)).not.toContain(IBAN);
      const [row] = await fx.q("SELECT id, user_id, kind, envelope FROM refund_destinations");
      expect(row).toMatchObject({ user_id: buyer, kind: "iban" });
      const envelope = row.envelope as Buffer;
      expect(envelope.includes(Buffer.from(IBAN))).toBe(false);
      expect(envelope.includes(Buffer.from(HOLDER))).toBe(false);
      expect(JSON.parse(decryptField(keys, envelope, { rowId: row.id, userId: buyer }))).toEqual({ value: IBAN, holderName: HOLDER });
      expect(() => decryptField(keys, envelope, { rowId: row.id, userId: order.userId === buyer ? admin.userId : buyer })).toThrow();
      expect((await refundRow(order.id)).refund_destination_id).toBe(row.id);
    });

    it("raises refund.details_added on the first submission only and swaps nothing else", async () => {
      const { buyer, order, admin } = await setup();
      await choose(admin, order.id);
      await submit(buyer, order.id);
      await submit(buyer, order.id, { kind: "card", value: CARD, holderName: HOLDER });
      const items = await fx.q("SELECT type, required_permission, resolved_at FROM notifications ORDER BY type");
      expect(items).toEqual([
        { type: "refund.awaiting_completion", required_permission: "issue-refunds", resolved_at: null },
        { type: "refund.details_added", required_permission: "issue-refunds", resolved_at: null },
      ]);
      expect(await outbox()).toHaveLength(1);
    });

    it("writes a new write-once row on every change and points the refund at the latest (R6)", async () => {
      const { buyer, order, admin } = await setup();
      await choose(admin, order.id);
      await submit(buyer, order.id);
      await submit(buyer, order.id, { kind: "card", value: CARD, holderName: HOLDER });
      const rows = await fx.q("SELECT id, kind FROM refund_destinations ORDER BY created_at, id");
      expect(rows.map((r) => r.kind)).toEqual(["iban", "card"]);
      expect((await refundRow(order.id)).refund_destination_id).toBe(rows[1]!.id);
      await expect(fx.q("UPDATE refund_destinations SET kind = 'iban' WHERE id = $1", [rows[1]!.id])).rejects.toThrow();
      const profile = await getProfileOrder({ db: fx.db, userId: buyer, orderId: order.id, mediaBaseUrl: MEDIA });
      expect(profile.refundDetails).toEqual({ kind: "card", addedAt: expect.any(String) });
      expect(profile.flags).toMatchObject({ needsRefundDestination: false, canChangeRefundDestination: true });
      expect(JSON.stringify(profile)).not.toContain(CARD);
    });

    it("refuses invalid details with field errors and stores nothing (R5)", async () => {
      expect(refundDestinationBodySchema.safeParse({ kind: "iban", value: "IR062960000000100324200002", holderName: HOLDER }).success).toBe(false);
      expect(refundDestinationBodySchema.safeParse({ kind: "card", value: "4539578763621487", holderName: HOLDER }).success).toBe(false);
      expect(refundDestinationBodySchema.safeParse({ kind: "iban", value: IBAN, holderName: "A" }).success).toBe(false);
      expect(refundDestinationBodySchema.safeParse({ kind: "iban", value: IBAN, holderName: HOLDER, cvv: "123" }).success).toBe(false);
      expect(refundDestinationBodySchema.safeParse({ kind: "iban", value: IBAN.slice(2), holderName: HOLDER }).success).toBe(true);
      const parsed = refundDestinationBodySchema.safeParse({ kind: "iban", value: "nope", holderName: HOLDER });
      expect(parsed.success ? [] : parsed.error.issues.map((i) => [i.path.join("."), i.message])).toEqual([["value", "invalid_iban"]]);
      expect(await fx.q("SELECT 1 FROM refund_destinations")).toEqual([]);
    });

    it("is refused unless a bank refund is waiting: no refund row, a wallet refund, a completed one, another shopper's order (R6)", async () => {
      const { buyer, order, admin } = await setup();
      await expect(submit(buyer, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_not_needed" } });
      await expect(submit(await shared.user(), order.id)).rejects.toMatchObject({ statusCode: 404 });
      await expect(submit(buyer, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ statusCode: 404 });
      await choose(admin, order.id, "wallet");
      await expect(submit(buyer, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_not_needed" } });
      const bank = await setup();
      await choose(bank.admin, bank.order.id);
      await submit(bank.buyer, bank.order.id);
      await record(bank.admin, bank.order.id);
      await expect(submit(bank.buyer, bank.order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_not_needed" } });
      expect(await fx.q("SELECT 1 FROM refund_destinations")).toHaveLength(1);
    });
  });

  describe("reveal (R7, R8)", () => {
    it("returns the decrypted value and holder name and writes an audit event without them, every time", async () => {
      const { buyer, order, admin } = await withDetails();
      const first = await reveal(admin, order.id);
      expect(first).toEqual({ kind: "iban", value: IBAN, holderName: HOLDER });
      await reveal(admin, order.id);
      const events = (await audit()).filter((e) => e.action === "refund_destination.reveal");
      expect(events).toHaveLength(2);
      const destination = (await fx.q("SELECT id FROM refund_destinations"))[0].id;
      expect(events[0]).toMatchObject({ entity_type: "refund_destination", entity_id: destination, change_summary: { orderId: order.id } });
      expect(JSON.stringify(events)).not.toContain(IBAN);
      expect(JSON.stringify(events)).not.toContain(HOLDER);
      expect(buyer).toBeTruthy();
    });

    it("needs view-refund-destinations and is 409 refund_destination_missing before details exist", async () => {
      const { order, admin } = await setup();
      await choose(admin, order.id);
      await expect(reveal(admin, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_missing" } });
      expect((await audit()).filter((e) => e.action === "refund_destination.reveal")).toEqual([]);
      const withoutKey = actorOf(admin.userId, ["view-orders", "issue-refunds"]);
      await expect(reveal(withoutKey, order.id)).rejects.toMatchObject({ statusCode: 403 });
    });

    it("records a refused reveal as denied and an unreadable one as failed, never holding the destination (R7, R8)", async () => {
      const { order, admin } = await withDetails();
      const log = () => undefined;
      const record = async (error: unknown, permissions: string[]) => {
        const attempt = attemptFromRefusal({ method: "POST", path: `/api/v1/admin/orders/${order.id}/refund/destination/reveal?x=${IBAN}`, admin: { userId: admin.userId, permissions }, requestId: "req-9" }, toApiErrorBody(error));
        return recordAdminAttempt({ db: fx.db, log }, attempt!);
      };
      const withoutKey = actorOf(admin.userId, ["view-orders", "issue-refunds"]);
      expect(await record(await reveal(withoutKey, order.id).catch((e: unknown) => e), ["view-refund-destinations"])).toBe("written");
      await fx.q("ALTER TABLE refund_destinations DISABLE TRIGGER ALL");
      await fx.q("UPDATE refund_destinations SET envelope = set_byte(envelope, 20, get_byte(envelope, 20) # 255)");
      await fx.q("ALTER TABLE refund_destinations ENABLE TRIGGER ALL");
      expect(await record(await reveal(admin, order.id).catch((e: unknown) => e), ["view-refund-destinations"])).toBe("written");
      const rows = await fx.q("SELECT action, outcome, entity_type, entity_id, change_summary FROM admin_audit_events WHERE outcome <> 'success' ORDER BY created_at, id");
      expect(rows.map((row) => [row.action, row.outcome, row.change_summary.reasonCode])).toEqual([
        ["refund_destination.reveal", "denied", "missing_permission"],
        ["refund_destination.reveal", "failed", "unreadable"],
      ]);
      expect(rows.every((row) => row.entity_type === "order" && row.entity_id === order.id)).toBe(true);
      const everything = JSON.stringify(await fx.q("SELECT * FROM admin_audit_events"));
      for (const secret of [IBAN, CARD, HOLDER, "Holder"]) expect(everything).not.toContain(secret);
    });

    it("fails closed when the stored value cannot be decrypted and leaks nothing in the error", async () => {
      const { order, admin } = await withDetails();
      await fx.q("ALTER TABLE refund_destinations DISABLE TRIGGER ALL");
      await fx.q("UPDATE refund_destinations SET envelope = set_byte(envelope, 20, get_byte(envelope, 20) # 255)");
      await fx.q("ALTER TABLE refund_destinations ENABLE TRIGGER ALL");
      const error = await reveal(admin, order.id).catch((e: unknown) => e);
      expect(String(error)).not.toContain(IBAN);
      expect(error).toMatchObject({ statusCode: 500 });
      // A failed read is not a successful reveal: nothing is audited as one.
      expect((await audit()).filter((e) => e.action === "refund_destination.reveal")).toEqual([]);
    });

    it("an admin on their own order cannot get at it through the panel's read model (it only carries kind and date)", async () => {
      const { order, admin } = await withDetails();
      const detail = await detailOf(admin, order.id);
      expect(detail.refund).toMatchObject({ status: "details_added", destination: { kind: "iban", addedAt: expect.any(String) }, canReveal: true, canRecordTransfer: true, canSwitchToWallet: false });
      expect(JSON.stringify(detail)).not.toContain(IBAN);
      const noReveal = await detailOf(actorOf(admin.userId, ["view-orders", "issue-refunds"]), order.id);
      expect(noReveal.refund).toMatchObject({ canReveal: false, canRecordTransfer: true });
    });
  });

  describe("recording the transfer (R2, R3)", () => {
    it("completes the row, refunds the order, queues the completed SMS, resolves both items and audits without the destination", async () => {
      const { order, admin } = await withDetails();
      const result = await record(admin, order.id, { externalReference: "  BANK  REF-77 ", transferredOn: tehranToday() });
      expect(result).toMatchObject({ orderId: order.id, state: "refunded", refund: { method: "bank_transfer", amountToman: order.payableTotalToman, completed: true } });
      expect(await stateOf(order.id)).toBe("refunded");
      const row = await refundRow(order.id);
      expect(row).toMatchObject({ method: "bank_transfer", completed_by: admin.userId, external_reference: "BANK REF-77", transferred_on: tehranToday() });
      expect(row.completed_at).not.toBeNull();
      expect((await fx.q("SELECT 1 FROM wallet_ledger_entries"))).toEqual([]);
      expect((await outbox()).map((r) => r.event_key)).toEqual(["order.refund_details_needed", "order.refund_completed"]);
      const items = await fx.q("SELECT type, resolved_at FROM notifications ORDER BY type");
      expect(items.every((i) => i.resolved_at !== null)).toBe(true);
      const events = (await audit()).filter((e) => e.action === "refund.record_transfer");
      expect(events).toEqual([{ action: "refund.record_transfer", entity_type: "order", entity_id: order.id, change_summary: { refundId: row.id, amountToman: order.payableTotalToman, reference: "BANK REF-77", transferredOn: tehranToday() }, reason: null }]);
      const [history] = await fx.q("SELECT from_state, to_state, actor_user_id, reason FROM order_state_history WHERE order_id = $1", [order.id]);
      expect(history).toEqual({ from_state: "cancelled", to_state: "refunded", actor_user_id: admin.userId, reason: "Bank transfer recorded" });
    });

    it("is 409 refund_destination_missing before details exist and 409 refund_already_completed on a repeat, also in parallel", async () => {
      const early = await setup();
      await choose(early.admin, early.order.id);
      await expect(record(early.admin, early.order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_missing" } });
      expect(await stateOf(early.order.id)).toBe("cancelled");

      const { order, admin } = await withDetails();
      const other = actorOf(await shared.user());
      const results = await Promise.allSettled([record(admin, order.id), record(other, order.id)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ statusCode: 409, data: { code: "refund_already_completed" } });
      await expect(record(admin, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_already_completed" } });
      expect(await fx.q("SELECT 1 FROM order_state_history WHERE to_state = 'refunded'")).toHaveLength(1);
      expect((await outbox()).filter((r) => r.event_key === "order.refund_completed")).toHaveLength(1);
    });

    it("validates the reference (1 to 100) and the date: a real day, never in the future, never before the choice", async () => {
      expect(recordTransferBodySchema.safeParse({ externalReference: "", transferredOn: "2026-10-25" }).success).toBe(false);
      expect(recordTransferBodySchema.safeParse({ externalReference: "   ", transferredOn: "2026-10-25" }).success).toBe(false);
      expect(recordTransferBodySchema.safeParse({ externalReference: "x".repeat(101), transferredOn: "2026-10-25" }).success).toBe(false);
      expect(recordTransferBodySchema.safeParse({ externalReference: "x".repeat(100), transferredOn: "2026-10-25" }).success).toBe(true);
      expect(recordTransferBodySchema.safeParse({ externalReference: "a", transferredOn: "2026-02-30" }).success).toBe(false);
      expect(recordTransferBodySchema.safeParse({ externalReference: "a", transferredOn: "25/10/2026" }).success).toBe(false);
      expect(recordTransferBodySchema.safeParse({ externalReference: "a", transferredOn: "2026-10-25", amountToman: 1 }).success).toBe(false);
      const { order, admin } = await withDetails();
      const tomorrow = new Date(Date.now() + 36 * 3_600_000).toISOString().slice(0, 10);
      await expect(record(admin, order.id, { externalReference: "R", transferredOn: tomorrow })).rejects.toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { transferredOn: ["in_future"] } } });
      await expect(record(admin, order.id, { externalReference: "R", transferredOn: "2020-01-01" })).rejects.toMatchObject({ statusCode: 400, data: { fieldErrors: { transferredOn: ["before_choice"] } } });
      expect(await stateOf(order.id)).toBe("cancelled");
      await expect(record(admin, order.id, { externalReference: "R", transferredOn: tehranToday() })).resolves.toMatchObject({ state: "refunded" });
    });

    it("refuses the admin who bought the order, a viewer without issue-refunds, and a wallet refund row", async () => {
      const own = await shared.user();
      const order = await shared.order({ userId: own, state: "cancelled", paidAt: new Date() });
      const asBuyer = actorOf(own);
      await expect(record(asBuyer, order.id)).rejects.toMatchObject({ statusCode: 403, data: { code: "own_order" } });
      await expect(switchToWallet(asBuyer, order.id)).rejects.toMatchObject({ statusCode: 403, data: { code: "own_order" } });
      const { order: o2, admin } = await withDetails();
      await expect(record(actorOf(admin.userId, ["view-orders"]), o2.id)).rejects.toMatchObject({ statusCode: 403 });
      const wallet = await setup();
      await choose(wallet.admin, wallet.order.id, "wallet");
      await expect(record(wallet.admin, wallet.order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_already_completed" } });
    });

    it("an unknown order is 404 and an order with no refund row is 409 invalid_transition", async () => {
      const { order, admin } = await setup();
      await expect(record(admin, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ statusCode: 404 });
      await expect(record(admin, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "cancelled" } } });
    });
  });

  describe("switch to wallet (R4)", () => {
    it("credits the wallet once on the same row while no details exist, and audits refund.switch_to_wallet", async () => {
      const { buyer, order, admin } = await setup();
      await choose(admin, order.id);
      const before = await refundRow(order.id);
      const result = await switchToWallet(admin, order.id);
      expect(result).toMatchObject({ orderId: order.id, state: "refunded", refund: { id: before.id, method: "wallet", completed: true } });
      expect(await stateOf(order.id)).toBe("refunded");
      const row = await refundRow(order.id);
      expect(row).toMatchObject({ id: before.id, method: "wallet", completed_by: admin.userId, refund_destination_id: null });
      expect(row.wallet_ledger_entry_id).not.toBeNull();
      const credits = await fx.q("SELECT amount_toman, idempotency_key FROM wallet_ledger_entries WHERE order_id = $1", [order.id]);
      expect(credits).toEqual([{ amount_toman: String(order.payableTotalToman), idempotency_key: `refund:${order.id}` }]);
      expect((await fx.q("SELECT posted_balance_toman FROM wallet_accounts WHERE user_id = $1", [buyer]))[0].posted_balance_toman).toBe(String(order.payableTotalToman));
      expect((await outbox()).map((r) => r.event_key)).toEqual(["order.refund_details_needed", "order.refund_completed"]);
      expect((await audit()).map((e) => e.action)).toEqual(["refund.choose_bank_transfer", "refund.switch_to_wallet"]);
      expect((await fx.q("SELECT resolved_at FROM notifications WHERE type = 'refund.awaiting_completion'"))[0].resolved_at).not.toBeNull();
      // The shopper can no longer add details, and a repeat is not a second credit.
      await expect(submit(buyer, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_destination_not_needed" } });
      await expect(switchToWallet(admin, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_already_completed" } });
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries WHERE order_id = $1", [order.id])).toHaveLength(1);
    });

    it("is locked once the shopper has supplied details", async () => {
      const { order, admin } = await withDetails();
      await expect(switchToWallet(admin, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "cancelled" } } });
      expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toEqual([]);
      expect((await refundRow(order.id)).method).toBe("bank_transfer");
    });

    it("needs a bank refund row: none yet, or a wallet one, is refused", async () => {
      const { order, admin } = await setup();
      await expect(switchToWallet(admin, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      await expect(switchToWallet(actorOf(admin.userId, ["view-orders"]), order.id)).rejects.toMatchObject({ statusCode: 403 });
    });

    it("a switch racing the shopper's details: exactly one wins and the row stays consistent", async () => {
      const { buyer, order, admin } = await setup();
      await choose(admin, order.id);
      const results = await Promise.allSettled([switchToWallet(admin, order.id), submit(buyer, order.id)]);
      const row = await refundRow(order.id);
      if (row.method === "wallet") {
        expect(row.refund_destination_id).toBeNull();
        expect(await fx.q("SELECT 1 FROM wallet_ledger_entries WHERE order_id = $1", [order.id])).toHaveLength(1);
        expect(results[1]!.status).toBe("rejected");
      } else {
        expect(row.refund_destination_id).not.toBeNull();
        expect(results[0]!.status).toBe("rejected");
        expect(await fx.q("SELECT 1 FROM wallet_ledger_entries")).toEqual([]);
      }
    });
  });

  describe("no destination value anywhere else (R7, R8)", () => {
    it("never reaches the outbox, notifications, audit events, state history or an error", async () => {
      const { buyer, order, admin } = await setup();
      await choose(admin, order.id);
      const bad = await submit(buyer, order.id, { kind: "iban", value: IBAN, holderName: HOLDER });
      expect(bad.kind).toBe("iban");
      await reveal(admin, order.id);
      await record(admin, order.id);
      const everything = JSON.stringify([
        await fx.q("SELECT * FROM notification_outbox"),
        await fx.q("SELECT * FROM notifications"),
        await fx.q("SELECT * FROM admin_audit_events"),
        await fx.q("SELECT * FROM order_state_history"),
        await fx.q("SELECT * FROM order_refunds"),
      ]);
      expect(everything).not.toContain(IBAN);
      expect(everything).not.toContain(IBAN.slice(2));
      expect(everything).not.toContain(HOLDER);
      const error = await submit(buyer, order.id).catch((e: unknown) => e);
      expect(JSON.stringify(error)).not.toContain(IBAN);
    });
  });

  describe("the shopper's and the admin's read of a pending refund", () => {
    it("shows the shopper Add refund details until they add some, and the admin the awaiting state", async () => {
      const { buyer, order, admin } = await setup();
      await choose(admin, order.id);
      const before = await getProfileOrder({ db: fx.db, userId: buyer, orderId: order.id, mediaBaseUrl: MEDIA });
      expect(before.refundDetails).toBeNull();
      expect(before.flags).toMatchObject({ needsRefundDestination: true, canChangeRefundDestination: false });
      expect((await detailOf(admin, order.id)).refund).toMatchObject({ status: "awaiting_details", canSwitchToWallet: true, canRecordTransfer: false, destination: null });
      await submit(buyer, order.id);
      await record(admin, order.id);
      const done = await getProfileOrder({ db: fx.db, userId: buyer, orderId: order.id, mediaBaseUrl: MEDIA });
      expect(done.flags).toMatchObject({ needsRefundDestination: false, canChangeRefundDestination: false });
      expect(done.refundDetails).toEqual({ kind: "iban", addedAt: expect.any(String) });
      expect((await detailOf(admin, order.id)).refund).toMatchObject({ status: "completed", reference: "BANK-REF-77", transferredOn: tehranToday(), canSwitchToWallet: false, canRecordTransfer: false });
    });
  });
});
