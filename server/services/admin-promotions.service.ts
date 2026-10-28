import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminPromotionList, AdminPromotionRow, PromotionCreateBody, PromotionListQuery, PromotionPreviewBody, PromotionTarget } from "../../shared/schemas/admin-promotions";
import { derivePromotionStatus } from "../../shared/utils/promotion-status";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/promotions.repository";
import { containsPattern } from "../repositories/search.repository";
import { validationFailed } from "../utils/domain-errors";
import type { ObjectStorage } from "../utils/object-storage";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import { discardStagingCopy, type Promotion } from "./admin-media.service";
import { applyOwnerImage } from "./owner-image";

export interface PromotionDeps {
  db: Db;
  now?: () => Date;
  /** Needed only when the Promotion carries an image. */
  storage?: ObjectStorage;
}

function blank(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeTarget(target: PromotionTarget): PromotionTarget {
  if (target.kind === "all" || target.kind === "gender" || target.kind === "temperature") return target;
  const ids = [...new Set(target.ids)];
  if (ids.length === 0) throw validationFailed({ target: ["required"] });
  return { ...target, ids };
}

function toRow(record: repository.PromotionRecord, now: Date): AdminPromotionRow {
  return {
    id: record.id,
    title: { fa: record.titleFa, en: record.titleEn },
    percentage: record.percentage,
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt.toISOString(),
    enabled: record.enabled,
    target: { kind: record.targetKind, count: record.targetCount, value: record.targetValue },
    status: derivePromotionStatus(record, now),
    updatedAt: record.updatedAt.toISOString(),
  };
}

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

/** How many published perfumes a target would cover. It writes nothing. */
export async function previewPromotionMatches({ db }: PromotionDeps, body: PromotionPreviewBody): Promise<{ count: number }> {
  return { count: await repository.countPublishedMatches(db, normalizeTarget(body.target)) };
}

/**
 * Creates a Promotion and its audit event in one transaction. The audit names the chosen values in
 * both languages as they are at this moment. A half-filled subtitle never reaches here: the schema
 * rejects it, and the row check is the backstop.
 */
export async function createPromotion(deps: PromotionDeps, context: AuditContext, body: PromotionCreateBody): Promise<AdminPromotionRow> {
  const target = normalizeTarget(body.target);
  if (!(await repository.targetsExist(deps.db, target))) throw validationFailed({ target: ["invalid"] });
  const names = await repository.targetNames(deps.db, target);
  if (target.kind !== "all" && target.kind !== "gender" && target.kind !== "temperature" && names.length !== target.ids.length) {
    throw validationFailed({ target: ["invalid"] });
  }
  const subtitleFa = blank(body.subtitleFa);
  const subtitleEn = blank(body.subtitleEn);
  let staged: Promotion | undefined;
  const id = await auditedTransaction(deps.db, context, async (tx) => {
    const applied = await applyOwnerImage(tx, deps.storage, context.actorUserId, { purpose: "promotion" }, body);
    staged = applied.promotion;
    const values: repository.PromotionValues = {
      titleFa: body.titleFa,
      titleEn: body.titleEn,
      subtitleFa,
      subtitleEn,
      percentage: body.percentage,
      startsAt: new Date(body.startsAt),
      endsAt: new Date(body.endsAt),
      enabled: body.enabled,
      showInMarquee: body.showInMarquee,
      showAsBanner: body.showAsBanner,
      imageMediaObjectId: applied.image?.mediaObjectId ?? null,
      imageAltFa: applied.image?.altFa ?? null,
      imageAltEn: applied.image?.altEn ?? null,
      targetKind: target.kind,
    };
    const created = await repository.insertPromotion(tx, values, context.actorUserId);
    await repository.insertPromotionTargets(tx, created, target);
    return {
      result: created,
      audit: {
        action: "promotion.create",
        entityType: "promotion",
        entityId: created,
        changeSummary: {
          titleFa: values.titleFa,
          titleEn: values.titleEn,
          subtitleFa,
          subtitleEn,
          percentage: values.percentage,
          startsAt: values.startsAt.toISOString(),
          endsAt: values.endsAt.toISOString(),
          enabled: values.enabled,
          showInMarquee: values.showInMarquee,
          showAsBanner: values.showAsBanner,
          imageSet: applied.image != null,
          imageAltFa: applied.image?.altFa ?? null,
          imageAltEn: applied.image?.altEn ?? null,
          targetKind: target.kind,
          targets: names,
        },
      },
    };
  });
  if (staged && deps.storage) await discardStagingCopy(deps.storage, staged);
  const record = await repository.findPromotion(deps.db, id);
  if (!record) throw new Error("promotion vanished after insert");
  return toRow(record, (deps.now ?? (() => new Date()))());
}
