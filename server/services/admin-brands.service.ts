import type { Db, Tx } from "../database/types";
import { adminListQuerySchema, ADMIN_PAGE_SIZE, pageOffset, type AdminListQuery } from "../../shared/schemas/admin-list";
import type { AdminBrandList, AdminBrandRow, BrandInput } from "../../shared/schemas/admin-brands";
import type { AdminOptionsQuery, BrandOption } from "../../shared/schemas/admin-options";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-brands.repository";
import { perfumeIdsOfBrand, rebuildPerfumeSearchText } from "../repositories/perfume-search.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, duplicateName, inUse } from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import type { ObjectStorage } from "../utils/object-storage";
import { auditedIn, auditedTransaction, type AuditContext } from "./admin-audit.service";
import { discardStagingCopy, type Promotion } from "./admin-media.service";
import { applyOwnerImage } from "./owner-image";

export interface BrandDeps {
  db: Db;
  /** Needed only to attach an image (promotion to the public bucket). */
  storage?: ObjectStorage;
  /** The public media origin, to turn an object key into the image URL on rows. */
  mediaBaseUrl?: string;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");
const searchTextOf = (input: BrandInput) => normalizeSearchText(`${input.nameEn} ${input.nameFa ?? ""}`);
const toRow = (record: repository.BrandRecord, mediaBaseUrl = ""): AdminBrandRow => ({
  id: record.id,
  nameEn: record.nameEn,
  nameFa: record.nameFa,
  perfumeCount: record.perfumeCount,
  updatedAt: record.updatedAt.toISOString(),
  image: record.image
    ? { mediaObjectId: record.image.mediaObjectId, url: publicMediaUrl(mediaBaseUrl, record.image.objectKey), width: record.image.width, height: record.image.height, altFa: record.image.altFa, altEn: record.image.altEn }
    : null,
});

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

export async function listAdminBrands({ db, mediaBaseUrl }: BrandDeps, query: AdminListQuery): Promise<AdminBrandList> {
  const parsed = adminListQuerySchema.parse(query);
  const normalized = parsed.q ? normalizeSearchText(parsed.q) : "";
  const { rows, total } = await repository.listBrands(db, {
    pattern: normalized ? containsPattern(normalized) : undefined,
    offset: pageOffset(parsed.page),
    limit: ADMIN_PAGE_SIZE,
  });
  return { items: rows.map((row) => toRow(row, mediaBaseUrl)), total, page: parsed.page, pageSize: ADMIN_PAGE_SIZE };
}

/**
 * Creates a brand inside a transaction the caller owns and writes `brand.create` in it. The caller commits, then
 * calls `discardStagingCopy` for the returned promotion (the private copy of an attached image is deleted only after
 * the commit); if the transaction rolls back, the public copy is left to the usual orphan handling and nothing is discarded.
 */
export async function createBrandIn(tx: Tx, deps: Pick<BrandDeps, "storage">, context: AuditContext, input: BrandInput): Promise<{ id: string; promotion?: Promotion }> {
  try {
    let promotion: Promotion | undefined;
    const id = await auditedIn(tx, context, async () => {
      const applied = await applyOwnerImage(tx, deps.storage, context.actorUserId, { purpose: "brand" }, input);
      promotion = applied.promotion;
      const brandId = await repository.insertBrand(tx, { nameEn: input.nameEn, nameFa: input.nameFa, searchText: searchTextOf(input), image: applied.image });
      return {
        result: brandId,
        audit: { action: "brand.create", entityType: "brand", entityId: brandId, changeSummary: { nameEn: input.nameEn, nameFa: input.nameFa, ...(applied.image ? { image: "set" } : {}) } },
      };
    });
    return { id, promotion };
  } catch (error) {
    if (pgCode(error) === "23505") throw duplicateName("nameEn");
    throw error;
  }
}

export async function createBrand(deps: BrandDeps, context: AuditContext, input: BrandInput): Promise<AdminBrandRow> {
  const { id, promotion } = await deps.db.transaction((tx) => createBrandIn(tx, deps, context, input));
  if (promotion && deps.storage) await discardStagingCopy(deps.storage, promotion);
  return toRow((await repository.findBrand(deps.db, id))!, deps.mediaBaseUrl);
}

export async function updateBrand(deps: BrandDeps, context: AuditContext, id: string, input: BrandInput): Promise<AdminBrandRow> {
  let promotion: Promotion | undefined;
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const before = await repository.findBrand(tx, id);
      if (!before) throw notFound();
      const applied = await applyOwnerImage(tx, deps.storage, context.actorUserId, { purpose: "brand", owner: { kind: "brand", id } }, input);
      promotion = applied.promotion;
      await repository.updateBrand(tx, id, { nameEn: input.nameEn, nameFa: input.nameFa, searchText: searchTextOf(input), image: applied.image });
      // Perfumes' search text includes the brand's names, so a rename rebuilds it in the same transaction.
      if (before.nameEn !== input.nameEn || before.nameFa !== input.nameFa) {
        await rebuildPerfumeSearchText(tx, await perfumeIdsOfBrand(tx, id));
      }
      const changed: Record<string, unknown> = {};
      if (before.nameEn !== input.nameEn) changed.nameEn = { from: before.nameEn, to: input.nameEn };
      if (before.nameFa !== input.nameFa) changed.nameFa = { from: before.nameFa, to: input.nameFa };
      if (applied.image !== undefined) {
        const next = applied.image?.mediaObjectId ?? null;
        const current = before.image?.mediaObjectId ?? null;
        if (next !== current) changed.image = next ? "set" : "removed";
        else if (applied.image && (applied.image.altFa !== before.image?.altFa || applied.image.altEn !== before.image?.altEn)) changed.imageAlt = "changed";
      }
      return { result: undefined, audit: { action: "brand.update", entityType: "brand", entityId: id, changeSummary: changed } };
    });
    if (promotion && deps.storage) await discardStagingCopy(deps.storage, promotion);
  } catch (error) {
    if (pgCode(error) === "23505") throw duplicateName("nameEn");
    throw error;
  }
  return toRow((await repository.findBrand(deps.db, id))!, deps.mediaBaseUrl);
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
    if (pgCode(error) === "23503" || pgCode(error) === "23001") throw inUse();
    throw error;
  }
}

export async function brandOptions({ db, mediaBaseUrl }: BrandDeps, query: AdminOptionsQuery): Promise<{ items: BrandOption[] }> {
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const rows = await repository.brandOptionRows(db, {
    pattern: normalized ? containsPattern(normalized) : undefined,
    ids: query.ids,
    limit: query.limit,
  });
  const items = rows.map(({ objectKey, ...row }) => ({ ...row, imageUrl: objectKey ? publicMediaUrl(mediaBaseUrl ?? "", objectKey) : null }));
  return { items };
}
