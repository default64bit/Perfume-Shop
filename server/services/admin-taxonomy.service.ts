import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, adminListQuerySchema, pageOffset, type AdminListQuery } from "../../shared/schemas/admin-list";
import type { AdminOptionsQuery, TaxonomyOption } from "../../shared/schemas/admin-options";
import type { AdminTaxonomyList, AdminTaxonomyRow, TaxonomyInput } from "../../shared/schemas/admin-taxonomy";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-taxonomy.repository";
import { OCCASION, SCENT_NOTE, type TaxonomyDescriptor, type TaxonomyRecord } from "../repositories/admin-taxonomy.repository";
import { rebuildPerfumeSearchText } from "../repositories/perfume-search.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, duplicateName, inUse } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

export interface TaxonomyDeps {
  db: Db;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");
const searchTextOf = (input: TaxonomyInput) => normalizeSearchText(`${input.nameEn} ${input.nameFa}`);
const toRow = (record: TaxonomyRecord): AdminTaxonomyRow => ({ ...record, updatedAt: record.updatedAt.toISOString() });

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

  return {
    async list({ db }: TaxonomyDeps, query: AdminListQuery): Promise<AdminTaxonomyList> {
      const parsed = adminListQuerySchema.parse(query);
      const normalized = parsed.q ? normalizeSearchText(parsed.q) : "";
      const { rows, total } = await repository.listRecords(db, d, {
        pattern: normalized ? containsPattern(normalized) : undefined,
        offset: pageOffset(parsed.page),
        limit: ADMIN_PAGE_SIZE,
      });
      return { items: rows.map(toRow), total, page: parsed.page, pageSize: ADMIN_PAGE_SIZE };
    },

    async create({ db }: TaxonomyDeps, context: AuditContext, input: TaxonomyInput): Promise<AdminTaxonomyRow> {
      try {
        const id = await auditedTransaction(db, context, async (tx) => {
          const recordId = await repository.insertRecord(tx, d, { ...input, searchText: searchTextOf(input) });
          return {
            result: recordId,
            audit: { action: action("create"), entityType: d.kind, entityId: recordId, changeSummary: { nameEn: input.nameEn, nameFa: input.nameFa } },
          };
        });
        return toRow((await repository.findRecord(db, d, id))!);
      } catch (error) {
        if (pgCode(error) === "23505") throw duplicateName("nameEn");
        throw error;
      }
    },

    async update({ db }: TaxonomyDeps, context: AuditContext, id: string, input: TaxonomyInput): Promise<AdminTaxonomyRow> {
      try {
        await auditedTransaction(db, context, async (tx) => {
          const before = await repository.findRecord(tx, d, id);
          if (!before) throw notFound();
          await repository.updateRecord(tx, d, id, { ...input, searchText: searchTextOf(input) });
          const changed: Record<string, { from: string; to: string }> = {};
          if (before.nameEn !== input.nameEn) changed.nameEn = { from: before.nameEn, to: input.nameEn };
          if (before.nameFa !== input.nameFa) changed.nameFa = { from: before.nameFa, to: input.nameFa };
          // A perfume's search text includes these names, so a rename rebuilds it in the same transaction.
          if (Object.keys(changed).length > 0) await rebuildPerfumeSearchText(tx, await repository.perfumeIdsOf(tx, d, id));
          return { result: undefined, audit: { action: action("update"), entityType: d.kind, entityId: id, changeSummary: changed } };
        });
      } catch (error) {
        if (pgCode(error) === "23505") throw duplicateName("nameEn");
        throw error;
      }
      return toRow((await repository.findRecord(db, d, id))!);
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
        if (pgCode(error) === "23503") throw inUse();
        throw error;
      }
    },

    async options({ db }: TaxonomyDeps, query: AdminOptionsQuery): Promise<{ items: TaxonomyOption[] }> {
      const normalized = query.q ? normalizeSearchText(query.q) : "";
      const items = await repository.optionRows(db, d, { pattern: normalized ? containsPattern(normalized) : undefined, ids: query.ids, limit: query.limit });
      return { items };
    },
  };
}

export const scentNoteService = createTaxonomyService(SCENT_NOTE);
export const occasionService = createTaxonomyService(OCCASION);
