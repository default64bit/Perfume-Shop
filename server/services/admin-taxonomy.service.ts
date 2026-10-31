import type { Db, Tx } from "../database/types";
import type { ObjectStorage } from "../utils/object-storage";
import { ADMIN_PAGE_SIZE, adminListQuerySchema, pageOffset, type AdminListQuery } from "../../shared/schemas/admin-list";
import type { AdminOptionsQuery, TaxonomyOption } from "../../shared/schemas/admin-options";
import type { AdminTaxonomyList, AdminTaxonomyRow, TaxonomyInput } from "../../shared/schemas/admin-taxonomy";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-taxonomy.repository";
import { OCCASION, SCENT_NOTE, type TaxonomyDescriptor, type TaxonomyRecord } from "../repositories/admin-taxonomy.repository";
import { rebuildPerfumeSearchText } from "../repositories/perfume-search.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, duplicateName, inUse } from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import { auditedIn, auditedTransaction, type AuditContext } from "./admin-audit.service";
import { discardStagingCopy, type Promotion } from "./admin-media.service";
import { applyOwnerImage, type OwnerImageInput } from "./owner-image";

export interface TaxonomyDeps {
  db: Db;
  /** Needed only to attach an image (promotion to the public bucket). */
  storage?: ObjectStorage;
  /** The public media origin, to turn an object key into the image URL on rows. */
  mediaBaseUrl?: string;
}

/** Create/update body: the names, plus the image fields for record types that carry an image (ignored for the others). */
export type TaxonomySaveInput = TaxonomyInput & OwnerImageInput;

const notFound = () => new DomainError(404, "Not Found", "not_found");
const searchTextOf = (input: Pick<TaxonomyInput, "nameFa" | "nameEn">) => normalizeSearchText(`${input.nameEn} ${input.nameFa}`);
const toRow = (record: TaxonomyRecord, mediaBaseUrl = ""): AdminTaxonomyRow => ({
  id: record.id,
  nameFa: record.nameFa,
  nameEn: record.nameEn,
  perfumeCount: record.perfumeCount,
  updatedAt: record.updatedAt.toISOString(),
  ...(record.image === undefined
    ? {}
    : {
        image: record.image
          ? { mediaObjectId: record.image.mediaObjectId, url: publicMediaUrl(mediaBaseUrl, record.image.objectKey), width: record.image.width, height: record.image.height, altFa: record.image.altFa, altEn: record.image.altEn }
          : null,
      }),
});

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

/**
 * Admin management of one record type that has Persian and English names and no other fields
 * (scent notes, occasions): list, create, update, delete and read-only options. Every write is one
 * audited transaction; a rename also rebuilds the search text of the perfumes that reference it.
 */
export function createTaxonomyService(d: TaxonomyDescriptor) {
  const action = (verb: string) => `${d.kind}.${verb}`;
  // Record types without an image column ignore image fields in the input.
  const imagePart = (input: TaxonomySaveInput): OwnerImageInput => (d.image ? input : {});

  /**
   * Creates a record inside a transaction the caller owns and writes `<kind>.create` in it. The caller commits,
   * then calls `discardStagingCopy` for the returned promotion (the private copy of an attached image goes only
   * after the commit).
   */
  const createIn = async (tx: Tx, deps: Pick<TaxonomyDeps, "storage">, context: AuditContext, input: TaxonomySaveInput): Promise<{ id: string; promotion?: Promotion }> => {
    try {
      let promotion: Promotion | undefined;
      const id = await auditedIn(tx, context, async () => {
        const applied = await applyOwnerImage(tx, deps.storage, context.actorUserId, { purpose: "scent-note" }, imagePart(input));
        promotion = applied.promotion;
        const recordId = await repository.insertRecord(tx, d, { nameFa: input.nameFa, nameEn: input.nameEn, searchText: searchTextOf(input), image: applied.image });
        return {
          result: recordId,
          audit: { action: action("create"), entityType: d.kind, entityId: recordId, changeSummary: { nameEn: input.nameEn, nameFa: input.nameFa, ...(applied.image ? { image: "set" } : {}) } },
        };
      });
      return { id, promotion };
    } catch (error) {
      if (pgCode(error) === "23505") throw duplicateName("nameEn");
      throw error;
    }
  };

  return {
    createIn,

    async list({ db, mediaBaseUrl }: TaxonomyDeps, query: AdminListQuery): Promise<AdminTaxonomyList> {
      const parsed = adminListQuerySchema.parse(query);
      const normalized = parsed.q ? normalizeSearchText(parsed.q) : "";
      const { rows, total } = await repository.listRecords(db, d, {
        pattern: normalized ? containsPattern(normalized) : undefined,
        offset: pageOffset(parsed.page),
        limit: ADMIN_PAGE_SIZE,
      });
      return { items: rows.map((row) => toRow(row, mediaBaseUrl)), total, page: parsed.page, pageSize: ADMIN_PAGE_SIZE };
    },

    async create(deps: TaxonomyDeps, context: AuditContext, input: TaxonomySaveInput): Promise<AdminTaxonomyRow> {
      const { id, promotion } = await deps.db.transaction((tx) => createIn(tx, deps, context, input));
      if (promotion && deps.storage) await discardStagingCopy(deps.storage, promotion);
      return toRow((await repository.findRecord(deps.db, d, id))!, deps.mediaBaseUrl);
    },

    async update(deps: TaxonomyDeps, context: AuditContext, id: string, input: TaxonomySaveInput): Promise<AdminTaxonomyRow> {
      let promotion: Promotion | undefined;
      try {
        await auditedTransaction(deps.db, context, async (tx) => {
          const before = await repository.findRecord(tx, d, id);
          if (!before) throw notFound();
          const applied = await applyOwnerImage(tx, deps.storage, context.actorUserId, { purpose: "scent-note", owner: { kind: "scent-note", id } }, imagePart(input));
          promotion = applied.promotion;
          await repository.updateRecord(tx, d, id, { nameFa: input.nameFa, nameEn: input.nameEn, searchText: searchTextOf(input), image: applied.image });
          const changed: Record<string, unknown> = {};
          if (before.nameEn !== input.nameEn) changed.nameEn = { from: before.nameEn, to: input.nameEn };
          if (before.nameFa !== input.nameFa) changed.nameFa = { from: before.nameFa, to: input.nameFa };
          // A perfume's search text includes these names, so a rename rebuilds it in the same transaction.
          if (changed.nameEn || changed.nameFa) await rebuildPerfumeSearchText(tx, await repository.perfumeIdsOf(tx, d, id));
          if (applied.image !== undefined) {
            const next = applied.image?.mediaObjectId ?? null;
            const current = before.image?.mediaObjectId ?? null;
            if (next !== current) changed.image = next ? "set" : "removed";
            else if (applied.image && (applied.image.altFa !== before.image?.altFa || applied.image.altEn !== before.image?.altEn)) changed.imageAlt = "changed";
          }
          return { result: undefined, audit: { action: action("update"), entityType: d.kind, entityId: id, changeSummary: changed } };
        });
        if (promotion && deps.storage) await discardStagingCopy(deps.storage, promotion);
      } catch (error) {
        if (pgCode(error) === "23505") throw duplicateName("nameEn");
        throw error;
      }
      return toRow((await repository.findRecord(deps.db, d, id))!, deps.mediaBaseUrl);
    },

    async remove({ db }: TaxonomyDeps, context: AuditContext, id: string): Promise<void> {
      try {
        await auditedTransaction(db, context, async (tx) => {
          const before = await repository.findRecord(tx, d, id);
          if (!before) throw notFound();
          if (before.perfumeCount > 0) throw inUse();
          await repository.deleteRecord(tx, d, id);
          return { result: undefined, audit: { action: action("delete"), entityType: d.kind, entityId: id, changeSummary: { nameEn: before.nameEn } } };
        });
      } catch (error) {
        // A perfume that references the record between the check and the delete is stopped by the foreign key.
        if (pgCode(error) === "23503" || pgCode(error) === "23001") throw inUse();
        throw error;
      }
    },

    async options({ db, mediaBaseUrl }: TaxonomyDeps, query: AdminOptionsQuery): Promise<{ items: TaxonomyOption[] }> {
      const normalized = query.q ? normalizeSearchText(query.q) : "";
      const rows = await repository.optionRows(db, d, { pattern: normalized ? containsPattern(normalized) : undefined, ids: query.ids, limit: query.limit });
      const items = rows.map(({ objectKey, ...row }) => ({ ...row, imageUrl: objectKey ? publicMediaUrl(mediaBaseUrl ?? "", objectKey) : null }));
      return { items };
    },
  };
}

export const scentNoteService = createTaxonomyService(SCENT_NOTE);
export const occasionService = createTaxonomyService(OCCASION);
