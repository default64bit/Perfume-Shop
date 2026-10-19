import type { Db } from "../database/types";
import { adminListQuerySchema, ADMIN_PAGE_SIZE, pageOffset, type AdminListQuery } from "../../shared/schemas/admin-list";
import type { AdminBrandList, AdminBrandRow, BrandInput } from "../../shared/schemas/admin-brands";
import type { AdminOptionsQuery, BrandOption } from "../../shared/schemas/admin-options";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-brands.repository";
import { perfumeIdsOfBrand, rebuildPerfumeSearchText } from "../repositories/perfume-search.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, duplicateName, inUse } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

export interface BrandDeps {
  db: Db;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");
const searchTextOf = (input: BrandInput) => normalizeSearchText(`${input.nameEn} ${input.nameFa ?? ""}`);
const toRow = (record: repository.BrandRecord): AdminBrandRow => ({ ...record, updatedAt: record.updatedAt.toISOString() });

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

export async function listAdminBrands({ db }: BrandDeps, query: AdminListQuery): Promise<AdminBrandList> {
  const parsed = adminListQuerySchema.parse(query);
  const normalized = parsed.q ? normalizeSearchText(parsed.q) : "";
  const { rows, total } = await repository.listBrands(db, {
    pattern: normalized ? containsPattern(normalized) : undefined,
    offset: pageOffset(parsed.page),
    limit: ADMIN_PAGE_SIZE,
  });
  return { items: rows.map(toRow), total, page: parsed.page, pageSize: ADMIN_PAGE_SIZE };
}

export async function createBrand({ db }: BrandDeps, context: AuditContext, input: BrandInput): Promise<AdminBrandRow> {
  try {
    const id = await auditedTransaction(db, context, async (tx) => {
      const brandId = await repository.insertBrand(tx, { nameEn: input.nameEn, nameFa: input.nameFa, searchText: searchTextOf(input) });
      return {
        result: brandId,
        audit: { action: "brand.create", entityType: "brand", entityId: brandId, changeSummary: { nameEn: input.nameEn, nameFa: input.nameFa } },
      };
    });
    return toRow((await repository.findBrand(db, id))!);
  } catch (error) {
    if (pgCode(error) === "23505") throw duplicateName("nameEn");
    throw error;
  }
}

export async function updateBrand({ db }: BrandDeps, context: AuditContext, id: string, input: BrandInput): Promise<AdminBrandRow> {
  try {
    await auditedTransaction(db, context, async (tx) => {
      const before = await repository.findBrand(tx, id);
      if (!before) throw notFound();
      await repository.updateBrand(tx, id, { nameEn: input.nameEn, nameFa: input.nameFa, searchText: searchTextOf(input) });
      // Perfumes' search text includes the brand's names, so a rename rebuilds it in the same transaction.
      if (before.nameEn !== input.nameEn || before.nameFa !== input.nameFa) {
        await rebuildPerfumeSearchText(tx, await perfumeIdsOfBrand(tx, id));
      }
      const changed: Record<string, { from: string | null; to: string | null }> = {};
      if (before.nameEn !== input.nameEn) changed.nameEn = { from: before.nameEn, to: input.nameEn };
      if (before.nameFa !== input.nameFa) changed.nameFa = { from: before.nameFa, to: input.nameFa };
      return { result: undefined, audit: { action: "brand.update", entityType: "brand", entityId: id, changeSummary: changed } };
    });
  } catch (error) {
    if (pgCode(error) === "23505") throw duplicateName("nameEn");
    throw error;
  }
  return toRow((await repository.findBrand(db, id))!);
}

export async function deleteBrand({ db }: BrandDeps, context: AuditContext, id: string): Promise<void> {
  try {
    await auditedTransaction(db, context, async (tx) => {
      const before = await repository.findBrand(tx, id);
      if (!before) throw notFound();
      if (before.perfumeCount > 0) throw inUse();
      await repository.deleteBrand(tx, id);
      return { result: undefined, audit: { action: "brand.delete", entityType: "brand", entityId: id, changeSummary: { nameEn: before.nameEn } } };
    });
  } catch (error) {
    // A perfume that references the brand between the check and the delete is stopped by the foreign key.
    if (pgCode(error) === "23503") throw inUse();
    throw error;
  }
}

export async function brandOptions({ db }: BrandDeps, query: AdminOptionsQuery): Promise<{ items: BrandOption[] }> {
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const items = await repository.brandOptionRows(db, {
    pattern: normalized ? containsPattern(normalized) : undefined,
    ids: query.ids,
    limit: query.limit,
  });
  return { items };
}
