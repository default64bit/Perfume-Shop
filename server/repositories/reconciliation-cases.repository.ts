import { and, asc, count, desc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { alias, type PgColumn } from "drizzle-orm/pg-core";
import type { Executor } from "../database/types";
import { orders, paymentAttempts, paymentIntents, paymentReconciliationCases, refundDestinations, users } from "../database/schema";
import { BULK_DISMISSIBLE_PROVIDERS, LOW_RISK_REASONS, type ReconciliationReason, type ReconciliationResolution, type ReconciliationSubjectFilter, type ReconciliationTab } from "../../shared/schemas/admin-reconciliation";

// The reconciliation cases of the admin queue and the Sheet (admin-payment-reconciliation spec). Reads never
// write. Locks are taken in one order everywhere: the payment intent row, then the order row, then the case
// row, then the wallet row (the callback and expiry already take the intent lock first).

const c = paymentReconciliationCases;
const resolver = alias(users, "resolver");
const fullName = (given: PgColumn, family: PgColumn) => sql<string | null>`nullif(btrim(coalesce(${given}, '') || ' ' || coalesce(${family}, '')), '')`;

/** The subject is still live (an order waiting for payment, a top-up still open), so its case cannot be resolved yet. */
const liveSql = sql<boolean>`(${paymentIntents.kind} = 'order' AND ${orders.state} = 'pending_payment') OR (${paymentIntents.kind} = 'wallet_topup' AND ${paymentIntents.status} = 'open')`;
const bulkProviderSql = sql`${paymentAttempts.provider} IN (${sql.join(BULK_DISMISSIBLE_PROVIDERS.map((provider) => sql`${provider}`), sql`, `)})`;
const lowRiskSql = sql`(${c.reason} IN (${sql.join(LOW_RISK_REASONS.map((reason) => sql`${reason}`), sql`, `)}) AND ${bulkProviderSql})`;
const needsReviewSql = sql`NOT (${lowRiskSql})`;

export interface CaseFilter {
  tab: ReconciliationTab;
  type?: ReconciliationReason;
  subject: ReconciliationSubjectFilter;
  search?: CaseSearch;
}

/** What the one search box meant (the service classifies the text). */
export type CaseSearch =
  | { kind: "phone"; phoneE164: string }
  | { kind: "order"; orderNumber: number }
  | { kind: "reference"; providerReference: string }
  | { kind: "authority"; authority: string }
  /** Text that can match nothing. */
  | { kind: "none" };

const searchCondition = (search: CaseSearch | undefined): SQL | undefined => {
  if (!search) return undefined;
  switch (search.kind) {
    case "phone":
      return eq(users.phoneE164, search.phoneE164);
    case "order":
      return eq(orders.orderNumber, search.orderNumber);
    case "reference":
      return eq(paymentAttempts.providerReference, search.providerReference);
    case "authority":
      return eq(paymentAttempts.authority, search.authority);
    default:
      return sql`false`;
  }
};

export interface CaseRow {
  id: string;
  openedAt: Date;
  reason: ReconciliationReason;
  intentKind: "order" | "wallet_topup";
  orderId: string | null;
  orderNumber: number | null;
  userId: string;
  userName: string | null;
  userPhone: string;
  expectedAmountToman: number;
  authority: string | null;
  provider: string;
  subjectState: string;
  live: boolean;
  resolution: ReconciliationResolution | null;
  confirmedAmountToman: number | null;
  resolvedByName: string | null;
  resolvedAt: Date | null;
}

const listColumns = {
  id: c.id,
  openedAt: c.openedAt,
  reason: c.reason,
  intentKind: c.intentKind,
  orderId: paymentIntents.orderId,
  orderNumber: orders.orderNumber,
  userId: paymentIntents.userId,
  userName: fullName(users.givenName, users.familyName),
  userPhone: users.phoneE164,
  expectedAmountToman: c.expectedAmountToman,
  authority: paymentAttempts.authority,
  provider: paymentAttempts.provider,
  subjectState: sql<string>`coalesce(${orders.state}::text, ${paymentIntents.status}::text)`,
  live: liveSql,
  resolution: c.resolution,
  confirmedAmountToman: c.confirmedAmountToman,
  resolvedByName: fullName(resolver.givenName, resolver.familyName),
  resolvedAt: c.resolvedAt,
};


const normalizeRow = <T extends { orderNumber: number | string | null }>(row: T) => ({ ...row, orderNumber: row.orderNumber === null ? null : Number(row.orderNumber) });

/**
 * One page of a tab. Open lists the needs-review cases first, then the likely-returned-automatically ones, each oldest
 * first; Resolved lists the newest resolution first.
 */
export async function listCases(db: Executor, filter: CaseFilter, page: { offset: number; limit: number }): Promise<{ rows: CaseRow[]; total: number }> {
  const where = and(
    eq(c.status, filter.tab === "open" ? "open" : "resolved"),
    filter.type ? eq(c.reason, filter.type) : undefined,
    filter.subject === "all" ? undefined : eq(paymentIntents.kind, filter.subject === "order" ? "order" : "wallet_topup"),
    searchCondition(filter.search),
  );
  const order = filter.tab === "open" ? [asc(sql`(CASE WHEN ${lowRiskSql} THEN 1 ELSE 0 END)`), asc(c.openedAt), asc(c.id)] : [desc(c.resolvedAt), desc(c.id)];
  const [rows, [totalRow]] = await Promise.all([
    db
      .select(listColumns)
      .from(c)
      .innerJoin(paymentIntents, eq(paymentIntents.id, c.paymentIntentId))
      .innerJoin(users, eq(users.id, paymentIntents.userId))
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, c.paymentAttemptId))
      .leftJoin(orders, eq(orders.id, paymentIntents.orderId))
      .leftJoin(resolver, eq(resolver.id, c.resolvedBy))
      .where(where)
      .orderBy(...order)
      .limit(page.limit)
      .offset(page.offset),
    db
      .select({ n: count() })
      .from(c)
      .innerJoin(paymentIntents, eq(paymentIntents.id, c.paymentIntentId))
      .innerJoin(users, eq(users.id, paymentIntents.userId))
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, c.paymentAttemptId))
      .leftJoin(orders, eq(orders.id, paymentIntents.orderId))
      .where(where),
  ]);
  return { rows: rows.map(normalizeRow), total: totalRow?.n ?? 0 };
}

/** Open needs-review cases: the tab label and the nav badge, whatever the filters. */
export async function countNeedsReview(db: Executor): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(c)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, c.paymentAttemptId))
    .where(and(eq(c.status, "open"), needsReviewSql));
  return row?.n ?? 0;
}

/** When the longest-waiting needs-review case was opened. Null when none waits. */
export async function oldestNeedsReviewSince(db: Executor): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`min(${c.openedAt})`.mapWith((value) => (value === null ? null : new Date(value as string))) })
    .from(c)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, c.paymentAttemptId))
    .where(and(eq(c.status, "open"), needsReviewSql));
  return row?.at ?? null;
}

export async function countLowRisk(db: Executor): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(c)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, c.paymentAttemptId))
    .where(and(eq(c.status, "open"), lowRiskSql));
  return row?.n ?? 0;
}

export interface CaseDetailRow extends CaseRow {
  paymentIntentId: string;
  status: "open" | "resolved";
  attemptStatus: string;
  safeResponseCode: string | null;
  providerReference: string | null;
  redirectedAt: Date | null;
  callbackReceivedAt: Date | null;
  verificationStartedAt: Date | null;
  verifiedAt: Date | null;
  intentAmountToman: number;
  deadlineAt: Date;
  orderPayableTotalToman: number | null;
  evidenceReference: string | null;
  resolutionReason: string | null;
  amountMismatchReason: string | null;
  externalReference: string | null;
  transferredOn: string | null;
  returnDetailsRequestedAt: Date | null;
  destination: { kind: "card" | "iban"; addedAt: Date } | null;
}

export async function findCase(db: Executor, caseId: string): Promise<CaseDetailRow | undefined> {
  const [row] = await db
    .select({
    ...listColumns,
    paymentIntentId: c.paymentIntentId,
    status: c.status,
    attemptStatus: sql<string>`${paymentAttempts.status}::text`,
    safeResponseCode: paymentAttempts.safeResponseCode,
    providerReference: paymentAttempts.providerReference,
    redirectedAt: paymentAttempts.redirectedAt,
    callbackReceivedAt: paymentAttempts.callbackReceivedAt,
    verificationStartedAt: paymentAttempts.verificationStartedAt,
    verifiedAt: paymentAttempts.verifiedAt,
    intentAmountToman: paymentIntents.amountToman,
    deadlineAt: paymentIntents.deadlineAt,
    orderPayableTotalToman: orders.payableTotalToman,
    evidenceReference: c.evidenceReference,
    resolutionReason: c.resolutionReason,
    amountMismatchReason: c.amountMismatchReason,
    externalReference: c.externalReference,
    transferredOn: sql<string | null>`${c.transferredOn}::text`,
    returnDetailsRequestedAt: c.returnDetailsRequestedAt,
    destinationKind: refundDestinations.kind,
    destinationAddedAt: refundDestinations.createdAt,
    })
    .from(c)
    .innerJoin(paymentIntents, eq(paymentIntents.id, c.paymentIntentId))
    .innerJoin(users, eq(users.id, paymentIntents.userId))
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, c.paymentAttemptId))
    .leftJoin(orders, eq(orders.id, paymentIntents.orderId))
    .leftJoin(resolver, eq(resolver.id, c.resolvedBy))
    .leftJoin(refundDestinations, eq(refundDestinations.id, c.refundDestinationId))
    .where(eq(c.id, caseId))
    .limit(1);
  if (!row) return undefined;
  const { destinationKind, destinationAddedAt, ...rest } = row;
  return { ...normalizeRow(rest), destination: destinationKind && destinationAddedAt ? { kind: destinationKind, addedAt: destinationAddedAt } : null };
}

/** The other cases on the same payment intent. */
export async function siblingCases(db: Executor, intentId: string, exceptCaseId: string): Promise<{ id: string; reason: ReconciliationReason; status: "open" | "resolved" }[]> {
  return db
    .select({ id: c.id, reason: c.reason, status: c.status })
    .from(c)
    .where(and(eq(c.paymentIntentId, intentId), sql`${c.id} <> ${exceptCaseId}`))
    .orderBy(asc(c.openedAt), asc(c.id));
}

export interface CaseContext {
  caseId: string;
  intentId: string;
  intentKind: "order" | "wallet_topup";
  orderId: string | null;
  userId: string;
  provider: string;
}

/** Which intent, order, shopper and gateway a case belongs to (an unlocked read: the caller then locks in the agreed order). */
export async function caseContext(db: Executor, caseId: string): Promise<CaseContext | undefined> {
  const [row] = await db
    .select({ caseId: c.id, intentId: c.paymentIntentId, intentKind: c.intentKind, orderId: paymentIntents.orderId, userId: paymentIntents.userId, provider: paymentAttempts.provider })
    .from(c)
    .innerJoin(paymentIntents, eq(paymentIntents.id, c.paymentIntentId))
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, c.paymentAttemptId))
    .where(eq(c.id, caseId))
    .limit(1);
  return row;
}

export interface LockedCase {
  id: string;
  paymentIntentId: string;
  intentKind: "order" | "wallet_topup";
  reason: ReconciliationReason;
  status: "open" | "resolved";
  expectedAmountToman: number;
  openedAt: Date;
  resolution: ReconciliationResolution | null;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  refundDestinationId: string | null;
  returnDetailsRequestedAt: Date | null;
}

export async function lockCase(tx: Executor, caseId: string): Promise<LockedCase | undefined> {
  const [row] = await tx
    .select({
      id: c.id,
      paymentIntentId: c.paymentIntentId,
      intentKind: c.intentKind,
      reason: c.reason,
      status: c.status,
      expectedAmountToman: c.expectedAmountToman,
      openedAt: c.openedAt,
      resolution: c.resolution,
      resolvedBy: c.resolvedBy,
      resolvedAt: c.resolvedAt,
      refundDestinationId: c.refundDestinationId,
      returnDetailsRequestedAt: c.returnDetailsRequestedAt,
    })
    .from(c)
    .where(eq(c.id, caseId))
    .for("update")
    .limit(1);
  return row;
}

export interface Resolution {
  resolution: ReconciliationResolution;
  resolvedBy: string;
  evidenceReference: string;
  resolutionReason: string;
  confirmedAmountToman?: number;
  amountMismatchReason?: string;
  walletLedgerEntryId?: string;
  externalReference?: string;
  transferredOn?: string;
}

/** Closes the case. The schema checks that the evidence, the ledger entry (credits) and the destination and reference (returns) are there. */
export async function markResolved(tx: Executor, caseId: string, values: Resolution): Promise<void> {
  await tx
    .update(c)
    .set({
      status: "resolved",
      resolution: values.resolution,
      resolvedBy: values.resolvedBy,
      resolvedAt: sql`now()`,
      evidenceReference: values.evidenceReference,
      resolutionReason: values.resolutionReason,
      confirmedAmountToman: values.confirmedAmountToman ?? null,
      amountMismatchReason: values.amountMismatchReason ?? null,
      walletLedgerEntryId: values.walletLedgerEntryId ?? null,
      externalReference: values.externalReference ?? null,
      transferredOn: values.transferredOn ?? null,
    })
    .where(eq(c.id, caseId));
}

/** Records that the shop asked the shopper for return details; returns the time. */
export async function setReturnDetailsRequested(tx: Executor, caseId: string): Promise<Date> {
  const [row] = await tx.update(c).set({ returnDetailsRequestedAt: sql`now()` }).where(eq(c.id, caseId)).returning({ at: c.returnDetailsRequestedAt });
  return row!.at!;
}

/** What the order's SMS and the shopper's cases need from the order. */
export interface CaseOrder {
  orderNumber: number;
  locale: "fa" | "en";
  phone: string;
}

export async function caseOrder(tx: Executor, orderId: string): Promise<CaseOrder | undefined> {
  const [row] = await tx.select({ orderNumber: orders.orderNumber, locale: orders.checkoutLocale, phone: orders.purchaserPhoneSnapshot }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return row ? { ...row, orderNumber: Number(row.orderNumber) } : undefined;
}

export interface AskedCase {
  id: string;
  expectedAmountToman: number;
  hasDestination: boolean;
}

/** The order's open cases where the shop asked for return details (there is one per redirected attempt, so a few at most). */
export async function askedCasesOfOrder(tx: Executor, orderId: string): Promise<AskedCase[]> {
  const rows = await tx
    .select({ id: c.id, expectedAmountToman: c.expectedAmountToman, destinationId: c.refundDestinationId })
    .from(c)
    .innerJoin(paymentIntents, eq(paymentIntents.id, c.paymentIntentId))
    .where(and(eq(paymentIntents.orderId, orderId), eq(c.status, "open"), isNotNull(c.returnDetailsRequestedAt)))
    .orderBy(asc(c.openedAt), asc(c.id));
  return rows.map((row) => ({ id: row.id, expectedAmountToman: row.expectedAmountToman, hasDestination: row.destinationId !== null }));
}

/** Every asked case of the order now returns to the shopper's latest row. */
export async function pointCasesAt(tx: Executor, caseIds: string[], destinationId: string): Promise<void> {
  if (caseIds.length === 0) return;
  await tx.update(c).set({ refundDestinationId: destinationId }).where(inArray(c.id, caseIds));
}

/** The shopper's view of an ended order's open return request: its amount, the details they supplied (kind and date only). */
export async function returnRequestOf(db: Executor, orderId: string): Promise<{ amountToman: number; destination: { kind: "card" | "iban"; addedAt: Date } | null } | undefined> {
  const [row] = await db
    .select({ amountToman: c.expectedAmountToman, kind: refundDestinations.kind, addedAt: refundDestinations.createdAt })
    .from(c)
    .innerJoin(paymentIntents, eq(paymentIntents.id, c.paymentIntentId))
    .leftJoin(refundDestinations, eq(refundDestinations.id, c.refundDestinationId))
    .where(and(eq(paymentIntents.orderId, orderId), eq(c.status, "open"), isNotNull(c.returnDetailsRequestedAt)))
    .orderBy(desc(c.returnDetailsRequestedAt), desc(c.id))
    .limit(1);
  if (!row) return undefined;
  return { amountToman: row.amountToman, destination: row.kind && row.addedAt ? { kind: row.kind, addedAt: row.addedAt } : null };
}
