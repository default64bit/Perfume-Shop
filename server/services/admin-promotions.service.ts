import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminPromotionList, AdminPromotionRow, PromotionCreateBody, PromotionListQuery } from "../../shared/schemas/admin-promotions";
import { derivePromotionStatus } from "../../shared/utils/promotion-status";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/promotions.repository";
import { containsPattern } from "../repositories/search.repository";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

export interface PromotionDeps {
  db: Db;
  now?: () => Date;
}

function toRow(record: repository.PromotionRecord, now: Date): AdminPromotionRow {
  return {
    id: record.id,
    title: { fa: record.titleFa, en: record.titleEn },
    percentage: record.percentage,
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt.toISOString(),
    enabled: record.enabled,
    target: "all",
    status: derivePromotionStatus(record, now),
    updatedAt: record.updatedAt.toISOString(),
  };
}

const valuesOf = (body: PromotionCreateBody): repository.PromotionValues => ({
  titleFa: body.titleFa,
  titleEn: body.titleEn,
  percentage: body.percentage,
  startsAt: new Date(body.startsAt),
  endsAt: new Date(body.endsAt),
  enabled: body.enabled,
});

/** The audit snapshot of a new all-products Promotion. Instants are ISO text. */
const summaryOf = (values: repository.PromotionValues) => ({
  titleFa: values.titleFa,
  titleEn: values.titleEn,
  percentage: values.percentage,
  startsAt: values.startsAt.toISOString(),
  endsAt: values.endsAt.toISOString(),
  enabled: values.enabled,
  targetKind: "all" as const,
});

/** The Promotions list: newest first, 20 per page, status derived at server time. Search matches either title. */
export async function listAdminPromotions({ db, now = () => new Date() }: PromotionDeps, query: PromotionListQuery): Promise<AdminPromotionList> {
  const at = now();
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const { rows, total } = await repository.listPromotions(
    db,
    { pattern: normalized ? containsPattern(normalized) : undefined, status: query.status },
    { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE },
    at,
  );
  return { items: rows.map((row) => toRow(row, at)), total, page: query.page, pageSize: ADMIN_PAGE_SIZE };
}

/** Creates an all-products Promotion and its audit event in one transaction. */
export async function createPromotion(deps: PromotionDeps, context: AuditContext, body: PromotionCreateBody): Promise<AdminPromotionRow> {
  const values = valuesOf(body);
  const id = await auditedTransaction(deps.db, context, async (tx) => {
    const created = await repository.insertPromotion(tx, values, context.actorUserId);
    return { result: created, audit: { action: "promotion.create", entityType: "promotion", entityId: created, changeSummary: summaryOf(values) } };
  });
  const record = await repository.findPromotion(deps.db, id);
  if (!record) throw new Error("promotion vanished after insert");
  return toRow(record, (deps.now ?? (() => new Date()))());
}
