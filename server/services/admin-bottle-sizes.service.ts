import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import { bottleSizeListQuerySchema, type AdminBottleSizeList, type AdminBottleSizeRow, type BottleSizeInput, type BottleSizeListQuery } from "../../shared/schemas/admin-bottle-sizes";
import * as repository from "../repositories/admin-bottle-sizes.repository";
import { DomainError, duplicateSize } from "../utils/domain-errors";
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
  const { rows, total } = await repository.listBottleSizes(db, { offset: pageOffset(page), limit: ADMIN_PAGE_SIZE });
  return { items: rows.map(toRow), total, page, pageSize: ADMIN_PAGE_SIZE };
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
