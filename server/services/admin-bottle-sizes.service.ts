import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import { bottleSizeListQuerySchema, type AdminBottleSizeList, type AdminBottleSizeRow, type BottleSizeInput, type BottleSizeListQuery } from "../../shared/schemas/admin-bottle-sizes";
import * as repository from "../repositories/admin-bottle-sizes.repository";
import { DomainError, duplicateSize, inUse, invalidTransition, pricesIncomplete } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

export interface BottleSizeDeps {
  db: Db;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");
const toRow = (record: repository.BottleSizeRecord): AdminBottleSizeRow => ({
  id: record.id,
  sizeMl: record.sizeMl,
  enabled: record.enabled,
  createdAt: record.createdAt.toISOString(),
  updatedAt: record.updatedAt.toISOString(),
  coverage: record.coverage,
  pricedCount: record.pricedCount,
  usage: record.usage,
});

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

export async function listAdminBottleSizes({ db }: BottleSizeDeps, query: BottleSizeListQuery): Promise<AdminBottleSizeList> {
  const { page } = bottleSizeListQuerySchema.parse(query);
  const { rows, total, enabledCount } = await repository.listBottleSizes(db, { offset: pageOffset(page), limit: ADMIN_PAGE_SIZE });
  return { items: rows.map(toRow), total, enabledCount, page, pageSize: ADMIN_PAGE_SIZE };
}

/** Stages a new, disabled size. The unique index on millilitres decides duplicates, so a race gets the same error. */
export async function createBottleSize({ db }: BottleSizeDeps, context: AuditContext, input: BottleSizeInput): Promise<AdminBottleSizeRow> {
  try {
    const id = await auditedTransaction(db, context, async (tx) => {
      const sizeId = await repository.insertBottleSize(tx, input.sizeMl);
      return { result: sizeId, audit: { action: "bottle-size.create", entityType: "bottle_size", entityId: sizeId, changeSummary: { sizeMl: input.sizeMl } } };
    });
    const created = await repository.findBottleSize(db, id);
    if (!created) throw notFound();
    return toRow(created);
  } catch (error) {
    if (pgCode(error) === "23505") throw duplicateSize();
    throw error;
  }
}

async function reload(db: Db, id: string): Promise<AdminBottleSizeRow> {
  const record = await repository.findBottleSize(db, id);
  if (!record) throw notFound();
  return toRow(record);
}

/**
 * Enables a disabled size, atomically: only when no published perfume (available or not) lacks its
 * price. The size row is locked first, so a publish that already holds the sizes shared is waited for
 * and its perfume is counted (the publish path locks the sizes shared before it reads the enabled ones).
 */
export async function enableBottleSize({ db }: BottleSizeDeps, context: AuditContext, id: string): Promise<AdminBottleSizeRow> {
  await auditedTransaction(db, context, async (tx) => {
    const size = await repository.lockBottleSize(tx, id);
    if (!size) throw notFound();
    if (size.enabled) throw invalidTransition();
    const missing = await repository.countPublishedWithoutPrice(tx, id);
    if (missing > 0) throw pricesIncomplete(missing);
    await repository.setBottleSizeEnabled(tx, id, true);
    return { result: undefined, audit: { action: "bottle-size.enable", entityType: "bottle_size", entityId: id, changeSummary: { sizeMl: size.sizeMl } } };
  });
  return reload(db, id);
}

/** Disables an enabled size. Prices, orders and carts are untouched, and the last enabled size may be disabled too. */
export async function disableBottleSize({ db }: BottleSizeDeps, context: AuditContext, id: string): Promise<AdminBottleSizeRow> {
  await auditedTransaction(db, context, async (tx) => {
    const size = await repository.lockBottleSize(tx, id);
    if (!size) throw notFound();
    if (!size.enabled) throw invalidTransition();
    await repository.setBottleSizeEnabled(tx, id, false);
    return { result: undefined, audit: { action: "bottle-size.disable", entityType: "bottle_size", entityId: id, changeSummary: { sizeMl: size.sizeMl } } };
  });
  return reload(db, id);
}

/**
 * Deletes a disabled size that was never used: no perfume price row and no order line. The size row
 * is locked first, which also holds off a price being added at the same moment (its foreign key waits),
 * and the foreign keys still stop anything that slips through.
 */
export async function deleteBottleSize({ db }: BottleSizeDeps, context: AuditContext, id: string): Promise<void> {
  try {
    await auditedTransaction(db, context, async (tx) => {
      const size = await repository.lockBottleSize(tx, id);
      if (!size) throw notFound();
      if (size.enabled) throw invalidTransition();
      const usage = await repository.bottleSizeUsage(tx, id);
      if (usage.prices > 0 || usage.orderLines > 0) throw inUse();
      await repository.deleteBottleSizeRow(tx, id);
      return { result: undefined, audit: { action: "bottle-size.delete", entityType: "bottle_size", entityId: id, changeSummary: { sizeMl: size.sizeMl } } };
    });
  } catch (error) {
    if (pgCode(error) === "23503") throw inUse();
    throw error;
  }
}
