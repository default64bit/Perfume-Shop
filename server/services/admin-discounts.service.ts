import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type {
  AdminDiscountList,
  AdminDiscountRow,
  DiscountCreateBody,
  DiscountListQuery,
  DiscountSaveBody,
} from "../../shared/schemas/admin-discounts";
import { deriveDiscountStatus } from "../../shared/utils/discount-status";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-discounts.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, duplicateCode, fieldLocked, inUse, invalidTransition, limitBelowUsage, staleVersion } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

export interface DiscountDeps {
  db: Db;
  now?: () => Date;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

function toRow(record: repository.DiscountRecord, now: Date): AdminDiscountRow {
  return {
    id: record.id,
    code: record.code,
    percentage: record.percentage,
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt.toISOString(),
    enabled: record.enabled,
    minSubtotalToman: record.minSubtotalToman,
    maxRedemptions: record.maxRedemptions,
    usage: { paid: record.paid, pending: record.pending, remaining: record.maxRedemptions === null ? null : Math.max(0, record.maxRedemptions - record.usedCount) },
    status: deriveDiscountStatus(record, now),
    used: record.used,
    updatedAt: record.updatedAt.toISOString(),
  };
}

const valuesOf = (body: DiscountCreateBody | DiscountSaveBody): repository.DiscountValues => ({
  code: body.code,
  percentage: body.percentage,
  startsAt: new Date(body.startsAt),
  endsAt: new Date(body.endsAt),
  minSubtotalToman: body.minSubtotalToman,
  maxRedemptions: body.maxRedemptions,
  enabled: body.enabled,
});

/** The audit summary of a code: its configuration, with instants as ISO text. */
const summaryOf = (values: repository.DiscountValues) => ({
  code: values.code,
  percentage: values.percentage,
  startsAt: values.startsAt.toISOString(),
  endsAt: values.endsAt.toISOString(),
  minSubtotalToman: values.minSubtotalToman,
  maxRedemptions: values.maxRedemptions,
  enabled: values.enabled,
});

/** The admin Discounts list (admin-discounts spec): newest first, 20 per page, derived status and usage counts at server time. */
export async function listAdminDiscounts({ db, now = () => new Date() }: DiscountDeps, query: DiscountListQuery): Promise<AdminDiscountList> {
  const at = now();
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const { rows, total } = await repository.listDiscounts(db, { pattern: normalized ? containsPattern(normalized) : undefined, status: query.status }, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE }, at);
  return { items: rows.map((row) => toRow(row, at)), total, page: query.page, pageSize: ADMIN_PAGE_SIZE };
}

async function reload(deps: DiscountDeps, id: string): Promise<AdminDiscountRow> {
  const record = await repository.findDiscount(deps.db, id);
  if (!record) throw notFound();
  return toRow(record, (deps.now ?? (() => new Date()))());
}

/** Creates a code. The unique index on `lower(code)` decides duplicates, so a race gets the same answer. */
export async function createDiscount(deps: DiscountDeps, context: AuditContext, body: DiscountCreateBody): Promise<AdminDiscountRow> {
  const values = valuesOf(body);
  try {
    const id = await auditedTransaction(deps.db, context, async (tx) => {
      const created = await repository.insertDiscount(tx, values, context.actorUserId);
      return { result: created, audit: { action: "discount.create", entityType: "discount", entityId: created, changeSummary: summaryOf(values) } };
    });
    return await reload(deps, id);
  } catch (error) {
    if (pgCode(error) === "23505") throw duplicateCode();
    throw error;
  }
}

/** Locks the code and checks the version the admin loaded; a mismatch answers the current code. */
async function lockedAt(tx: Parameters<typeof repository.lockDiscount>[0], deps: DiscountDeps, id: string, expectedUpdatedAt: string) {
  const record = await repository.lockDiscount(tx, id);
  if (!record) throw notFound();
  if (new Date(expectedUpdatedAt).getTime() !== record.updatedAt.getTime()) throw staleVersion(toRow(record, (deps.now ?? (() => new Date()))()) as unknown as Record<string, unknown>);
  return record;
}

/**
 * Saves a code. Once it has any reservation (even a released one) its code text and percentage are
 * locked (`409 field_locked`); the redemption limit may not drop below the current usage
 * (`422 limit_below_usage`). The row lock makes that check race-free against a reservation.
 */
export async function saveDiscount(deps: DiscountDeps, context: AuditContext, id: string, body: DiscountSaveBody): Promise<AdminDiscountRow> {
  const values = valuesOf(body);
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const current = await lockedAt(tx, deps, id, body.expectedUpdatedAt);
      if (current.used) {
        const locked = (["code", "percentage"] as const).filter((field) => current[field] !== values[field]);
        if (locked.length > 0) throw fieldLocked(locked);
      }
      if (values.maxRedemptions !== null && values.maxRedemptions < current.usedCount) throw limitBelowUsage(current.usedCount);

      const before = { code: current.code, percentage: current.percentage, startsAt: current.startsAt.toISOString(), endsAt: current.endsAt.toISOString(), minSubtotalToman: current.minSubtotalToman, maxRedemptions: current.maxRedemptions, enabled: current.enabled };
      const after = summaryOf(values);
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter((field) => before[field] !== after[field]);
      // Nothing changed: no write, no new version, no audit event.
      if (changed.length === 0) return { result: undefined, audit: null };
      await repository.updateDiscount(tx, id, values);
      return {
        result: undefined,
        audit: { action: "discount.update", entityType: "discount", entityId: id, changeSummary: Object.fromEntries(changed.map((field) => [field, { from: before[field], to: after[field] }])) },
      };
    });
  } catch (error) {
    if (pgCode(error) === "23505") throw duplicateCode();
    if (pgCode(error) === "23514") throw limitBelowUsage((await repository.findDiscount(deps.db, id))?.usedCount ?? 0); // the CHECK backstop
    throw error;
  }
  return reload(deps, id);
}

async function setEnabled(deps: DiscountDeps, context: AuditContext, id: string, expectedUpdatedAt: string, enabled: boolean): Promise<AdminDiscountRow> {
  await auditedTransaction(deps.db, context, async (tx) => {
    const current = await lockedAt(tx, deps, id, expectedUpdatedAt);
    if (current.enabled === enabled) throw invalidTransition();
    await repository.setDiscountEnabled(tx, id, enabled);
    return { result: undefined, audit: { action: enabled ? "discount.enable" : "discount.disable", entityType: "discount", entityId: id, changeSummary: { code: current.code } } };
  });
  return reload(deps, id);
}

export const enableDiscount = (deps: DiscountDeps, context: AuditContext, id: string, expectedUpdatedAt: string) => setEnabled(deps, context, id, expectedUpdatedAt, true);
export const disableDiscount = (deps: DiscountDeps, context: AuditContext, id: string, expectedUpdatedAt: string) => setEnabled(deps, context, id, expectedUpdatedAt, false);

/** Deletes a code that was never used (no reservation of any status); a used code answers `409 in_use`. */
export async function deleteDiscount(deps: DiscountDeps, context: AuditContext, id: string, expectedUpdatedAt: string): Promise<void> {
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const current = await lockedAt(tx, deps, id, expectedUpdatedAt);
      if (current.used) throw inUse();
      await repository.deleteDiscountRow(tx, id);
      return { result: undefined, audit: { action: "discount.delete", entityType: "discount", entityId: id, changeSummary: { code: current.code, percentage: current.percentage } } };
    });
  } catch (error) {
    if (pgCode(error) === "23503") throw inUse();
    throw error;
  }
}
