import type { Db, Tx } from "../database/types";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import {
  isLowRisk,
  type BulkNoFundsBody,
  type BulkResult,
  type ReconciliationCaseDetail,
  type ReconciliationList,
  type ReconciliationListItem,
  type ReconciliationListQuery,
  type RequestDetailsResult,
  type ResolveBody,
  type ResolveResult,
} from "../../shared/schemas/admin-reconciliation";
import type { RevealedDestination } from "../../shared/schemas/admin-refunds";
import { normalizeDigits, normalizeIranianMobile } from "../../shared/utils/phone";
import { tehranToday } from "../../shared/utils/tehran-time";
import * as detail from "../repositories/admin-order-detail.repository";
import * as callbacks from "../repositories/payment-callbacks.repository";
import * as transitions from "../repositories/order-transitions.repository";
import * as refunds from "../repositories/refunds.repository";
import * as repository from "../repositories/reconciliation-cases.repository";
import * as ledger from "../repositories/wallet-ledger.repository";
import { DomainError, caseAlreadyResolved, caseNotLowRisk, caseSubjectLive, ownCase, refundDestinationMissing, validationFailed } from "../utils/domain-errors";
import { decryptField, FieldEncryptionError, type FieldKeys } from "../utils/field-encryption";
import { auditedTransaction, type AuditContext, type AuditEntry } from "./admin-audit.service";
import type { AdminActor } from "./authorization";
import { recordNotificationEvent, resolveAttention } from "./notification-events.service";
import { expireDueIntents } from "./payment-expiry.service";

// The Payment reconciliation page's reads and decisions (admin-payment-reconciliation spec). Everything here is
// manual and local: the admin reads the merchant portal, the service records what they saw. Nothing calls a
// payment provider (no import of the payments integration), no order is settled, reopened or re-verified.

export interface ReconciliationDeps {
  db: Db;
  /** The destination encryption keys; only the reveal needs them. */
  keys?: FieldKeys;
  now?: () => Date;
}

const notFound = (caseId?: string) => new DomainError(404, "Not Found", "not_found", caseId ? { caseId } : {});
const forbidden = () => new DomainError(403, "Forbidden", "forbidden");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const needsResolvePermission = (actor: AdminActor) => {
  if (!actor.has("resolve-payment-reconciliation")) throw forbidden();
};

/**
 * What the one search box means (spec "Queue page"): an Iranian mobile → the shopper's phone; other digits up to 9
 * → an order number; longer digits → the provider's `ref_id`; text shaped like a Zarinpal authority → that
 * authority. Anything else can match nothing.
 */
export function classifyCaseSearch(q: string | undefined): repository.CaseSearch | undefined {
  const text = q?.trim();
  if (!text) return undefined;
  const phoneE164 = normalizeIranianMobile(text);
  if (phoneE164) return { kind: "phone", phoneE164 };
  const digits = normalizeDigits(text);
  if (/^\d+$/.test(digits)) return digits.length <= 9 ? { kind: "order", orderNumber: Number(digits) } : { kind: "reference", providerReference: digits };
  if (/^A[0-9A-Za-z]{9,63}$/.test(text)) return { kind: "authority", authority: text };
  return { kind: "none" };
}

const toItem = (row: repository.CaseRow): ReconciliationListItem => ({
  id: row.id,
  openedAt: row.openedAt.toISOString(),
  reason: row.reason,
  subject: row.intentKind === "order" && row.orderId ? { kind: "order", orderId: row.orderId, orderNumber: row.orderNumber ?? 0 } : { kind: "topup" },
  customer: { userId: row.userId, name: row.userName ?? "", phone: row.userPhone },
  expectedAmountToman: row.expectedAmountToman,
  authority: row.authority,
  provider: row.provider,
  subjectState: row.subjectState,
  live: row.live,
  resolution: row.resolution,
  confirmedAmountToman: row.confirmedAmountToman,
  resolvedByName: row.resolvedByName,
  resolvedAt: row.resolvedAt?.toISOString() ?? null,
});

/** One page of a tab (20 rows) with the real needs-review count. Read-only and unaudited. */
export async function listReconciliationCases({ db }: ReconciliationDeps, query: ReconciliationListQuery): Promise<ReconciliationList> {
  const search = classifyCaseSearch(query.q);
  const [{ rows, total }, needsReviewCount, lowRiskCount] = await Promise.all([
    repository.listCases(db, { tab: query.tab, subject: query.subject, ...(query.type ? { type: query.type } : {}), ...(search ? { search } : {}) }, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE }),
    repository.countNeedsReview(db),
    repository.countLowRisk(db),
  ]);
  return { items: rows.map(toItem), total, page: query.page, pageSize: ADMIN_PAGE_SIZE, needsReviewCount, lowRiskCount };
}

/** One case with the attempt's facts. An unknown or malformed id is `404`. Read-only; never calls the provider. */
export async function getReconciliationCase({ db }: ReconciliationDeps, actor: AdminActor, caseId: string): Promise<ReconciliationCaseDetail> {
  if (!UUID.test(caseId)) throw notFound();
  const row = await repository.findCase(db, caseId);
  if (!row) throw notFound();
  const iso = (value: Date | null) => value?.toISOString() ?? null;
  const resolverName = row.resolvedByName;
  const siblings = await repository.siblingCases(db, row.paymentIntentId, row.id);
  return {
    id: row.id,
    reason: row.reason,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    expectedAmountToman: row.expectedAmountToman,
    authority: row.authority,
    attempt: {
      providerReference: row.providerReference,
      redirectedAt: iso(row.redirectedAt),
      callbackReceivedAt: iso(row.callbackReceivedAt),
      verificationStartedAt: iso(row.verificationStartedAt),
      verifiedAt: iso(row.verifiedAt),
      status: row.attemptStatus,
      safeResponseCode: row.safeResponseCode,
    },
    customer: { userId: row.userId, name: row.userName ?? "", phone: row.userPhone },
    subject:
      row.intentKind === "order" && row.orderId
        ? { kind: "order", orderId: row.orderId, orderNumber: row.orderNumber ?? 0, state: row.subjectState, payableTotalToman: row.orderPayableTotalToman ?? row.intentAmountToman, live: row.live, deadlineAt: row.live ? row.deadlineAt.toISOString() : null }
        : { kind: "topup", state: row.subjectState, amountToman: row.intentAmountToman, live: row.live, deadlineAt: row.live ? row.deadlineAt.toISOString() : null },
    otherCases: siblings,
    resolution:
      row.status === "resolved" && row.resolution && row.resolvedAt
        ? {
            resolution: row.resolution,
            resolvedByName: resolverName,
            resolvedAt: row.resolvedAt.toISOString(),
            evidenceReference: row.evidenceReference ?? "",
            reason: row.resolutionReason ?? "",
            confirmedAmountToman: row.confirmedAmountToman,
            amountMismatchReason: row.amountMismatchReason,
            externalReference: row.externalReference,
            transferredOn: row.transferredOn,
          }
        : null,
    returnDetails: row.returnDetailsRequestedAt ? { requestedAt: row.returnDetailsRequestedAt.toISOString(), destination: row.destination ? { kind: row.destination.kind, addedAt: row.destination.addedAt.toISOString() } : null } : null,
    canResolve: actor.has("resolve-payment-reconciliation"),
    ownCase: row.userId === actor.userId,
    canReveal: actor.has("view-refund-destinations") && row.destination !== null,
  };
}

interface Resolvable {
  locked: repository.LockedCase;
  intent: callbacks.CallbackIntent;
  orderState: string | null;
}

/**
 * Takes the locks in the agreed order (intent, order, case) and checks what every decision on a case needs: it
 * exists, it is not about the admin's own payment (`403 own_case`, super included), it is still open (`409
 * case_already_resolved` names who resolved it and when) and its subject has ended (`409 case_subject_live`).
 * `caseId` is named on a refusal inside a batch.
 */
async function lockResolvable(tx: Tx, actor: AdminActor, context: repository.CaseContext, batch: boolean): Promise<Resolvable> {
  const caseId = batch ? context.caseId : undefined;
  const intent = await callbacks.lockIntent(tx, context.intentId);
  if (!intent) throw notFound(caseId);
  const order = context.orderId ? await transitions.lockOrder(tx, context.orderId) : undefined;
  const locked = await repository.lockCase(tx, context.caseId);
  if (!locked) throw notFound(caseId);
  if (intent.userId === actor.userId) throw ownCase();
  if (locked.status !== "open") {
    const names = await detail.namesOf(tx, locked.resolvedBy ? [locked.resolvedBy] : []);
    throw caseAlreadyResolved({ resolution: locked.resolution, resolvedByName: locked.resolvedBy ? (names.get(locked.resolvedBy) ?? null) : null, resolvedAt: locked.resolvedAt?.toISOString() ?? null }, caseId);
  }
  const live = context.intentKind === "order" ? order?.state === "pending_payment" : intent.status === "open";
  if (live) throw caseSubjectLive(intent.deadlineAt.toISOString(), caseId);
  return { locked, intent, orderState: order?.state ?? null };
}

const keyOf = (caseId: string) => attentionDedupeKey("reconciliation.needs_review", { caseId });

/**
 * Resolves one case from merchant-portal evidence (spec "Resolutions by subject"). A top-up is credited
 * (`wallet_credit`: one `late_topup_credit` with key `reconciliation:<caseId>` for the confirmed amount, which needs
 * a mismatch reason when it differs from the expected one) or closed as no money received; an order has the money
 * returned (`manual_return`: the shopper's destination, a confirmed amount, a transfer reference and day; the order's
 * state never changes) or is closed as no money received. Under the locks, so a repeat or a parallel submit is `409
 * case_already_resolved` and never credits twice. Audited as `reconciliation.resolve` without any destination.
 */
export async function resolveReconciliationCase(deps: ReconciliationDeps, actor: AdminActor, context: AuditContext, caseId: string, body: ResolveBody): Promise<ResolveResult> {
  needsResolvePermission(actor);
  const { db } = deps;
  const ctx = UUID.test(caseId) ? await repository.caseContext(db, caseId) : undefined;
  if (!ctx) throw notFound();
  // A top-up or order whose deadline has passed ends now (a local transition, never a provider call).
  await expireDueIntents({ db, now: deps.now ?? (() => new Date()) }, { intentId: ctx.intentId });

  return auditedTransaction<ResolveResult>(db, context, async (tx) => {
    const { locked, intent } = await lockResolvable(tx, actor, ctx, false);
    const allowed = ctx.intentKind === "wallet_topup" ? "wallet_credit" : "manual_return";
    if (body.resolution !== "no_funds_received" && body.resolution !== allowed) throw validationFailed({ resolution: ["not_allowed_for_subject"] });

    const expected = locked.expectedAmountToman;
    const confirmed = body.resolution === "no_funds_received" ? undefined : body.confirmedAmountToman!;
    if (confirmed !== undefined && confirmed !== expected && !body.amountMismatchReason) throw validationFailed({ amountMismatchReason: ["required"] });
    const mismatch = confirmed !== undefined && confirmed !== expected ? body.amountMismatchReason : undefined;

    let walletLedgerEntryId: string | undefined;
    if (body.resolution === "wallet_credit") {
      const wallet = await ledger.lockOrCreateWallet(tx, intent.userId);
      const balanceAfter = wallet.postedBalanceToman + confirmed!;
      const entry = await ledger.insertLedgerEntry(tx, {
        walletAccountId: wallet.id,
        type: "late_topup_credit",
        amountToman: confirmed!,
        balanceAfterToman: balanceAfter,
        paymentIntentId: intent.id,
        actorUserId: actor.userId,
        idempotencyKey: `reconciliation:${caseId}`,
      });
      // The top-up already has its credit (it settled normally): a second one is refused by the one-credit rule.
      if (!entry) throw validationFailed({ resolution: ["already_credited"] });
      await ledger.setPostedBalance(tx, wallet.id, balanceAfter);
      walletLedgerEntryId = entry.id;
    }

    if (body.resolution === "manual_return") {
      if (!locked.refundDestinationId) throw refundDestinationMissing();
      if (body.transferredOn! > tehranToday()) throw validationFailed({ transferredOn: ["in_future"] });
      if (body.transferredOn! < tehranToday(locked.openedAt)) throw validationFailed({ transferredOn: ["before_opened"] });
      const order = (await repository.caseOrder(tx, ctx.orderId!))!;
      await recordNotificationEvent(tx, { kind: "sms", event: "order.refund_completed", subject: { caseId }, order: { id: ctx.orderId!, locale: order.locale, phone: order.phone }, values: { number: order.orderNumber, amount: confirmed! } });
      await resolveAttention(tx, attentionDedupeKey("refund.details_added", { caseId }));
    }

    await repository.markResolved(tx, caseId, {
      resolution: body.resolution,
      resolvedBy: actor.userId,
      evidenceReference: body.evidenceReference,
      resolutionReason: body.reason,
      ...(confirmed !== undefined ? { confirmedAmountToman: confirmed } : {}),
      ...(mismatch ? { amountMismatchReason: mismatch } : {}),
      ...(walletLedgerEntryId ? { walletLedgerEntryId } : {}),
      ...(body.resolution === "manual_return" ? { externalReference: body.externalReference!, transferredOn: body.transferredOn! } : {}),
    });
    await resolveAttention(tx, keyOf(caseId));
    return {
      result: { id: caseId, status: "resolved" as const, resolution: body.resolution, confirmedAmountToman: confirmed ?? null },
      audit: {
        action: "reconciliation.resolve",
        entityType: "payment_reconciliation_case",
        entityId: caseId,
        changeSummary: {
          resolution: body.resolution,
          subject: ctx.intentKind,
          ...(ctx.orderId ? { orderId: ctx.orderId } : {}),
          expectedAmountToman: expected,
          confirmedAmountToman: confirmed ?? null,
          evidenceReference: body.evidenceReference,
          ...(mismatch ? { amountMismatchReason: mismatch } : {}),
          ...(body.resolution === "manual_return" ? { externalReference: body.externalReference, transferredOn: body.transferredOn } : {}),
        },
        reason: body.reason,
      },
    };
  });
}

/**
 * Asks the shopper for the card or IBAN the money goes back to (spec "Asking for return details"): an order case
 * only. Sets `return_details_requested_at`, queues the refund-details-needed SMS (once per case) and audits. A repeat
 * answers the first request and writes nothing.
 */
export async function requestReturnDetails(deps: ReconciliationDeps, actor: AdminActor, context: AuditContext, caseId: string): Promise<RequestDetailsResult> {
  needsResolvePermission(actor);
  const { db } = deps;
  const ctx = UUID.test(caseId) ? await repository.caseContext(db, caseId) : undefined;
  if (!ctx) throw notFound();
  await expireDueIntents({ db, now: deps.now ?? (() => new Date()) }, { intentId: ctx.intentId });

  return auditedTransaction<RequestDetailsResult>(db, context, async (tx) => {
    if (ctx.intentKind !== "order" || !ctx.orderId) throw validationFailed({ case: ["order_only"] });
    const { locked } = await lockResolvable(tx, actor, ctx, false);
    if (locked.returnDetailsRequestedAt) return { result: { id: caseId, requestedAt: locked.returnDetailsRequestedAt.toISOString() }, audit: null };
    const requestedAt = await repository.setReturnDetailsRequested(tx, caseId);
    const order = (await repository.caseOrder(tx, ctx.orderId))!;
    await recordNotificationEvent(tx, { kind: "sms", event: "order.refund_details_needed", subject: { caseId }, order: { id: ctx.orderId, locale: order.locale, phone: order.phone }, values: { number: order.orderNumber } });
    return {
      result: { id: caseId, requestedAt: requestedAt.toISOString() },
      audit: { action: "reconciliation.request_return_details", entityType: "payment_reconciliation_case", entityId: caseId, changeSummary: { orderId: ctx.orderId } },
    };
  });
}

/**
 * Marks up to 20 likely-returned-automatically cases as no money received, with one evidence note and one reason
 * (spec "Bulk"). All or nothing: one case that is resolved, not low-risk, still live or the admin's own, or that
 * does not exist, refuses the whole batch and names its id. One audit event per case.
 */
export async function bulkNoFunds(deps: ReconciliationDeps, actor: AdminActor, context: AuditContext, body: BulkNoFundsBody): Promise<BulkResult> {
  needsResolvePermission(actor);
  const { db } = deps;
  const contexts: repository.CaseContext[] = [];
  // Sorted so two overlapping batches take their locks in the same order.
  for (const id of [...body.caseIds].sort()) {
    const ctx = await repository.caseContext(db, id);
    if (!ctx) throw notFound(id);
    contexts.push(ctx);
  }
  for (const ctx of contexts) await expireDueIntents({ db, now: deps.now ?? (() => new Date()) }, { intentId: ctx.intentId });

  return auditedTransaction<BulkResult>(db, context, async (tx) => {
    const audits: AuditEntry[] = [];
    for (const ctx of contexts) {
      const { locked } = await lockResolvable(tx, actor, ctx, true);
      if (!isLowRisk(locked.reason, ctx.provider)) throw caseNotLowRisk(ctx.caseId);
      await repository.markResolved(tx, ctx.caseId, { resolution: "no_funds_received", resolvedBy: actor.userId, evidenceReference: body.evidenceReference, resolutionReason: body.reason });
      await resolveAttention(tx, keyOf(ctx.caseId));
      audits.push({
        action: "reconciliation.resolve",
        entityType: "payment_reconciliation_case",
        entityId: ctx.caseId,
        changeSummary: { resolution: "no_funds_received", subject: ctx.intentKind, ...(ctx.orderId ? { orderId: ctx.orderId } : {}), expectedAmountToman: locked.expectedAmountToman, confirmedAmountToman: null, evidenceReference: body.evidenceReference, bulk: true },
        reason: body.reason,
      });
    }
    return { result: { resolved: contexts.map((ctx) => ctx.caseId) }, audit: audits };
  });
}

const unreadable = () => new DomainError(500, "Internal Server Error", "refund_destination_unreadable");

/**
 * The audited reveal of the shopper's return destination from the case Sheet (refunds spec "Encryption and reveal"):
 * the same envelope and the same `refund_destination.reveal` event as the Refund panel, written in the reading
 * transaction. `409 refund_destination_missing` until the shopper has supplied details.
 */
export async function revealCaseDestination({ db, keys }: ReconciliationDeps, actor: AdminActor, context: AuditContext, caseId: string): Promise<RevealedDestination> {
  if (!actor.has("view-refund-destinations")) throw forbidden();
  if (!keys) throw unreadable();
  const ctx = UUID.test(caseId) ? await repository.caseContext(db, caseId) : undefined;
  if (!ctx) throw notFound();
  return auditedTransaction<RevealedDestination>(db, context, async (tx) => {
    const locked = await repository.lockCase(tx, caseId);
    if (!locked?.refundDestinationId) throw refundDestinationMissing();
    const destination = await refunds.findDestination(tx, locked.refundDestinationId);
    if (!destination) throw refundDestinationMissing();
    let payload: { value?: unknown; holderName?: unknown };
    try {
      payload = JSON.parse(decryptField(keys, destination.envelope, { rowId: destination.id, userId: destination.userId })) as typeof payload;
    } catch (error) {
      if (error instanceof FieldEncryptionError || error instanceof SyntaxError) throw unreadable();
      throw error;
    }
    if (typeof payload.value !== "string" || typeof payload.holderName !== "string") throw unreadable();
    return {
      result: { kind: destination.kind, value: payload.value, holderName: payload.holderName },
      audit: { action: "refund_destination.reveal", entityType: "refund_destination", entityId: destination.id, changeSummary: { caseId, ...(ctx.orderId ? { orderId: ctx.orderId } : {}) } },
    };
  });
}
