// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createMockGatewayState, createMockPaymentProvider } from "../../server/payments/mock-provider";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import { approveCancellationRequest } from "../../server/services/admin-cancellation-requests.service";
import { transitionAdminOrder } from "../../server/services/admin-order-detail.service";
import { bulkNoFunds, getReconciliationCase, resolveReconciliationCase } from "../../server/services/admin-reconciliation.service";
import { recordRefundTransfer, refundOrder, revealRefundDestination } from "../../server/services/admin-refunds.service";
import type { AdminActor } from "../../server/services/authorization";
import { requestOrderCancellation } from "../../server/services/cancellation-request.service";
import { placeOrder } from "../../server/services/checkout-order.service";
import { quoteCheckout } from "../../server/services/checkout-quote.service";
import { getPaymentOutcome } from "../../server/services/order-outcome.service";
import { handlePaymentCallback } from "../../server/services/payment-callback.service";
import { expireDueIntents } from "../../server/services/payment-expiry.service";
import { getProfileOrder } from "../../server/services/profile-orders.service";
import { setRefundDestination } from "../../server/services/refund-destination.service";
import { createTopup } from "../../server/services/topups.service";
import { getWallet } from "../../server/services/wallet.service";
import { parseFieldKeys } from "../../server/utils/field-encryption";
import { bulkNoFundsBodySchema, resolveBodySchema } from "../../shared/schemas/admin-reconciliation";
import { orderTransitionBodySchema } from "../../shared/schemas/admin-order-detail";
import { refundBodySchema, recordTransferBodySchema } from "../../shared/schemas/admin-refunds";
import { cancellationRequestBodySchema } from "../../shared/schemas/cancellation-requests";
import type { CheckoutQuoteRequest } from "../../shared/schemas/checkout-quote";
import { refundDestinationBodySchema } from "../../shared/schemas/refund-destination";
import type { PermissionKey } from "../../shared/constants/permissions";
import { tehranToday } from "../../shared/utils/tehran-time";
import { createAddressFactory } from "../fixtures/address-factory";
import { createDiscountFactory } from "../fixtures/discount-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The acceptance walkthrough of the Checkout and Orders effort (plan, "Acceptance walkthrough"), through the real
// services, the mock gateway and real PostgreSQL built from the committed migrations: configure delivery and gift
// wrap; a shopper places a wallet-plus-bank order with a code and it settles; an admin starts processing, the shopper
// asks to cancel, the admin approves, chooses a bank transfer, the shopper adds an IBAN, the admin reveals it
// (audited) and records the transfer; a second shopper's order expires after a redirect, a late OK callback opens
// superseded_success without a verification and the admin bulk-closes it; an unknown top-up is credited with a
// mismatch reason. The Telegram stage runs in telegram-bot.test.ts against the fake Bot API.
dbSuite("fresh-database walkthrough (checkout and orders)", () => {
  const fx = useCatalogFixtures();
  const MEDIA = "https://media.test/perfume-public";
  const CALLBACK = "https://shop.test/api/v1/payments/callback/mock";
  const IBAN = "IR062960000000100324200001";
  const keys = parseFieldKeys({ key: randomBytes(32).toString("base64"), version: 1 });
  const PERMISSIONS: PermissionKey[] = ["view-orders", "manage-order-fulfillment", "review-cancellation-requests", "issue-refunds", "view-refund-destinations", "view-payment-reconciliation", "resolve-payment-reconciliation"];
  const SCRATCH = [
    "notification_outbox", "notifications", "admin_audit_events", "payment_reconciliation_cases", "order_refunds", "refund_destinations", "order_cancellation_requests", "checkout_quotes",
    "discount_reservations", "discount_codes", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts", "payment_intents", "order_state_history", "order_items", "orders",
  ];

  beforeEach(async () => {
    for (const key of PERMISSIONS) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
  });
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  it("takes two shoppers from an empty cart to a refunded order, a closed late payment and a credited top-up", async () => {
    // The real clock: orders take their creation time from the database.
    let clock = new Date();
    let tokens = 0;
    const gateway = createMockGatewayState();
    const inner = createMockPaymentProvider(gateway);
    const verifyCalls: unknown[] = [];
    const provider = { ...inner, async verify(request: Parameters<typeof inner.verify>[0]) { verifyCalls.push(request); return inner.verify(request); } };
    const payment = () => ({ provider, callbackUrl: CALLBACK, now: () => clock });
    const newToken = () => `token-${(tokens += 1)}`;
    const authorityOf = (redirectUrl: string) => redirectUrl.split("/").pop()!;
    const actorOf = (userId: string): AdminActor => ({ userId, isSuper: false, permissions: PERMISSIONS, has: (key) => PERMISSIONS.includes(key) });
    const ctx = (actor: AdminActor) => ({ actorUserId: actor.userId, correlationId: "req-walkthrough" });
    const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string } }) => error);
    const orderState = async (id: string) => (await fx.q("SELECT state FROM orders WHERE id = $1", [id]))[0]!.state as string;
    const outbox = () => fx.q("SELECT event_key FROM notification_outbox ORDER BY created_at, id");
    const attention = () => fx.q("SELECT type, resolved_at FROM notifications ORDER BY created_at, id");
    const audit = () => fx.q("SELECT action FROM admin_audit_events ORDER BY created_at, id");
    const deps = { db: fx.db, mediaBaseUrl: MEDIA, keys };

    // --- Setup: delivery and gift wrap configured, a catalog, two shoppers and the admin ---------------
    await fx.q("UPDATE shop_settings SET delivery_fee_toman = 50000, free_delivery_threshold_toman = 2000000, gift_wrap_fee_toman = 30000, revision = 1 WHERE id = 1");
    const brand = await fx.brand("Walkthrough House");
    const size = await fx.size(50, true);
    const perfumeId = (await fx.perfume({ brandId: brand, prices: [[size, 400_000]] })).id;
    const shopperA = await fx.user();
    const shopperB = await fx.user();
    const admin = actorOf(await fx.user());
    const addressA = (await createAddressFactory(fx.q).address({ userId: shopperA, isDefault: true })).id;
    const addressB = (await createAddressFactory(fx.q).address({ userId: shopperB, isDefault: true })).id;
    const request = (addressId: string, overrides: Partial<CheckoutQuoteRequest> = {}): CheckoutQuoteRequest => ({
      lines: [{ perfumeId, sizeMl: 50, quantity: 2, lastSeenPriceToman: 400_000 }],
      addressId, givenName: "Sara", familyName: "Rad", telephone: null, recipient: null, discountCode: null, giftWrap: false, locale: "en", ...overrides,
    });
    const checkout = async (userId: string, addressId: string, overrides: Partial<CheckoutQuoteRequest> = {}) => {
      const quoted = await quoteCheckout({ db: fx.db, userId, now: () => clock, newToken }, request(addressId, overrides));
      return { quoted, placed: (await placeOrder({ db: fx.db, userId, now: () => clock, newToken, correlationId: "req-walkthrough", payment }, { ...request(addressId, overrides), token: quoted.token! })).order };
    };

    // --- 1. Shopper A: wallet plus bank, with a code and gift wrap -------------------------------------
    await createWalletFactory(fx.q).account({ userId: shopperA, postedBalanceToman: 300_000 });
    const { code } = await createDiscountFactory(fx.q).discount({ code: "WELCOME10", percentage: 10 });
    const first = await checkout(shopperA, addressA, { discountCode: code, giftWrap: true });
    // Merchandise 800,000 − 10% + delivery 50,000 + gift wrap 30,000 = 800,000; 300,000 from the wallet, the rest at the bank.
    expect(first.quoted).toMatchObject({ walletContributionToman: 300_000, gatewayAmountToman: 500_000 });
    expect(first.placed).toMatchObject({ status: "pending_payment", redirectUrl: expect.any(String) });
    expect(await outbox()).toEqual([]); // nothing is announced before payment
    const authority = authorityOf(first.placed.redirectUrl!);
    gateway.script(authority, "success");
    await handlePaymentCallback({ Authority: authority, Status: "OK" }, { db: fx.db, provider, now: () => clock, onSettlementError: (error) => { throw error; } });
    expect(await orderState(first.placed.orderId)).toBe("paid");
    expect((await fx.q("SELECT count(*)::int AS n FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'order_debit'", [first.placed.orderId]))[0]!.n).toBe(1);
    expect((await outbox()).map((row) => row.event_key)).toHaveLength(1); // the paid SMS row
    expect((await attention()).map((row) => row.type)).toContain("order.awaiting_processing");
    expect(await getNavCounts({ db: fx.db }, admin)).toMatchObject({ ordersNeedingAction: 1 });
    expect(await getPaymentOutcome({ db: fx.db, userId: shopperA, orderId: first.placed.orderId, now: () => clock })).toMatchObject({ outcome: "paid" });

    // --- 2. Fulfillment, cancellation request, approval, bank-transfer refund ---------------------------
    await transitionAdminOrder(deps, admin, ctx(admin), first.placed.orderId, orderTransitionBodySchema.parse({ to: "processing", expectedState: "paid" }));
    const asked = await requestOrderCancellation({ db: fx.db, userId: shopperA }, first.placed.orderId, cancellationRequestBodySchema.parse({ reason: "changed_mind" }));
    expect(await getNavCounts({ db: fx.db }, admin)).toMatchObject({ pendingCancellationRequests: 1 });
    expect((await failure(transitionAdminOrder(deps, admin, ctx(admin), first.placed.orderId, orderTransitionBodySchema.parse({ to: "shipped", expectedState: "processing" }))))?.data.code).toBe("cancellation_pending");
    await approveCancellationRequest(deps, admin, ctx(admin), asked.id);
    expect(await orderState(first.placed.orderId)).toBe("cancelled");
    await refundOrder(deps, admin, ctx(admin), first.placed.orderId, refundBodySchema.parse({ method: "bank_transfer", expectedState: "cancelled" }));
    await setRefundDestination({ db: fx.db, userId: shopperA, keys }, first.placed.orderId, refundDestinationBodySchema.parse({ kind: "iban", value: IBAN, holderName: "Sara Rad Holder" }));
    const revealed = await revealRefundDestination(deps, admin, ctx(admin), first.placed.orderId);
    expect(JSON.stringify(revealed)).toContain(IBAN.slice(2)); // shown to the admin once, audited below
    await recordRefundTransfer(deps, admin, ctx(admin), first.placed.orderId, recordTransferBodySchema.parse({ externalReference: "BANK-REF-77", transferredOn: tehranToday() }));
    expect(await orderState(first.placed.orderId)).toBe("refunded");
    expect(await getProfileOrder({ db: fx.db, userId: shopperA, orderId: first.placed.orderId, mediaBaseUrl: MEDIA })).toMatchObject({ state: "refunded" });
    const auditActions = (await audit()).map((row) => row.action);
    expect(auditActions.some((action) => action.includes("reveal"))).toBe(true); // the reveal is audited
    expect(auditActions.some((action) => action.startsWith("cancellation_request."))).toBe(true);
    // No destination value in the outbox or the audit trail.
    expect(JSON.stringify(await fx.q("SELECT * FROM notification_outbox"))).not.toContain(IBAN);
    expect(JSON.stringify(await fx.q("SELECT * FROM admin_audit_events"))).not.toContain(IBAN);

    // --- 3. Shopper B: an expired order, a late OK callback, a bulk close -------------------------------
    const second = await checkout(shopperB, addressB);
    const lateAuthority = authorityOf(second.placed.redirectUrl!);
    gateway.script(lateAuthority, "success");
    clock = new Date(clock.getTime() + 26 * 60_000); // past the deadline
    await expireDueIntents({ db: fx.db, now: () => clock });
    expect(await orderState(second.placed.orderId)).toBe("expired");
    const verifiesBefore = verifyCalls.length;
    await handlePaymentCallback({ Authority: lateAuthority, Status: "OK" }, { db: fx.db, provider, now: () => clock, onSettlementError: (error) => { throw error; } });
    expect(verifyCalls).toHaveLength(verifiesBefore); // a late callback is never verified
    expect(await orderState(second.placed.orderId)).toBe("expired"); // and never reopens the order
    const [lateCase] = await fx.q("SELECT id, reason FROM payment_reconciliation_cases WHERE payment_intent_id = (SELECT id FROM payment_intents WHERE order_id = $1)", [second.placed.orderId]);
    expect(lateCase).toMatchObject({ reason: "superseded_success" });
    const closed = await bulkNoFunds({ db: fx.db, keys }, admin, ctx(admin), bulkNoFundsBodySchema.parse({ caseIds: [lateCase!.id], evidenceReference: "ZP-PORTAL-LIST", reason: "Nothing captured in the portal" }));
    expect(closed).toBeDefined();
    expect((await fx.q("SELECT status FROM payment_reconciliation_cases WHERE id = $1", [lateCase!.id]))[0]!.status).not.toBe("open");

    // --- 4. An unknown top-up credited with a mismatch reason -------------------------------------------
    const created = await createTopup({ userId: shopperB, amountToman: 150_000, locale: "en" }, { db: fx.db, provider, callbackUrl: CALLBACK, now: () => clock });
    const topupAuthority = authorityOf(created.redirectUrl);
    gateway.script(topupAuthority, "unknown");
    await handlePaymentCallback({ Authority: topupAuthority, Status: "OK" }, { db: fx.db, provider, now: () => clock, onSettlementError: (error) => { throw error; } });
    const [unknownCase] = await fx.q("SELECT id, reason FROM payment_reconciliation_cases WHERE payment_intent_id = $1", [created.id]);
    expect(unknownCase).toMatchObject({ reason: "unknown" });
    expect(await getNavCounts({ db: fx.db }, admin)).toMatchObject({ openReconciliationCases: 1 });
    // A case on a live top-up cannot be resolved: it waits for the top-up's deadline.
    expect((await failure(resolveReconciliationCase({ db: fx.db, keys }, admin, ctx(admin), unknownCase!.id, resolveBodySchema.parse({ resolution: "no_funds_received", evidenceReference: "ZP-1", reason: "Too early to say" }))))?.data.code).toBe("case_subject_live");
    clock = new Date(clock.getTime() + 3 * 3_600_000);
    await expireDueIntents({ db: fx.db, now: () => clock });
    await getReconciliationCase({ db: fx.db, keys }, admin, unknownCase!.id);
    await resolveReconciliationCase({ db: fx.db, keys }, admin, ctx(admin), unknownCase!.id, resolveBodySchema.parse({
      resolution: "wallet_credit", evidenceReference: "ZP-TXN-90210", reason: "Portal shows the payment", confirmedAmountToman: 140_000, amountMismatchReason: "The bank kept a 10,000 Toman fee",
    }));
    expect((await getWallet({ db: fx.db, userId: shopperB, now: () => clock, topupLimits: { minToman: 1000, maxToman: 100_000_000 } })).postedBalanceToman).toBe(140_000);
    expect((await fx.q("SELECT count(*)::int AS n FROM wallet_ledger_entries WHERE type = 'late_topup_credit'"))[0]!.n).toBe(1);
    expect(await getNavCounts({ db: fx.db }, admin)).not.toHaveProperty("openReconciliationCases", 1);
  });
});
