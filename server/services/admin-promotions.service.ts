import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminPromotionDetail, AdminPromotionList, AdminPromotionRow, PromotionImage, PromotionCreateBody, PromotionListQuery, PromotionPreviewBody, PromotionSaveBody, PromotionTarget } from "../../shared/schemas/admin-promotions";
import { derivePromotionStatus } from "../../shared/utils/promotion-status";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/promotions.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, inUse, invalidTransition, staleVersion, validationFailed } from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import type { ObjectStorage } from "../utils/object-storage";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import { discardStagingCopy, type Promotion } from "./admin-media.service";
import { applyOwnerImage } from "./owner-image";

export interface PromotionDeps {
  db: Db;
  now?: () => Date;
  /** Needed only when the Promotion carries an image. */
  storage?: ObjectStorage;
  /** The public media origin, to turn an object key into an image URL on the edit dialog's copy. */
  mediaBaseUrl?: string;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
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
    usedByOrders: record.usedByOrders,
    updatedAt: record.updatedAt.toISOString(),
  };
}

function imageOf(record: repository.PromotionListRecord, mediaBaseUrl: string): PromotionImage | null {
  return record.imageMediaObjectId && record.imageObjectKey && record.imageWidth && record.imageHeight
    ? { mediaObjectId: record.imageMediaObjectId, url: publicMediaUrl(mediaBaseUrl, record.imageObjectKey), width: record.imageWidth, height: record.imageHeight, altFa: record.imageAltFa ?? "", altEn: record.imageAltEn ?? "" }
    : null;
}

/** The Promotions list: newest first, 20 per page, status derived at server time. Search matches either title. Each row carries its image for the card view. */
export async function listAdminPromotions({ db, now = () => new Date(), mediaBaseUrl = "" }: PromotionDeps, query: PromotionListQuery): Promise<AdminPromotionList> {
  const at = now();
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const { rows, total } = await repository.listPromotions(
    db,
    { pattern: normalized ? containsPattern(normalized) : undefined, status: query.status },
    { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE },
    at,
  );
  return { items: rows.map((row) => ({ ...toRow(row, at), image: imageOf(row, mediaBaseUrl) })), total, page: query.page, pageSize: ADMIN_PAGE_SIZE };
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

/** One Promotion with everything the dialog edits, read fresh so the update timestamp it carries is the current one. */
export async function getPromotionDetail({ db, now = () => new Date(), mediaBaseUrl = "" }: PromotionDeps, id: string): Promise<AdminPromotionDetail> {
  const record = await repository.findPromotionDetail(db, id);
  if (!record) throw notFound();
  const target = await repository.readTarget(db, id, record.targetKind);
  const choices = await repository.targetChoices(db, target);
  return {
    ...toRow(record, now()),
    subtitle: { fa: record.subtitleFa ?? "", en: record.subtitleEn ?? "" },
    showInMarquee: record.showInMarquee,
    showAsBanner: record.showAsBanner,
    image: imageOf(record, mediaBaseUrl),
    choices: choices.map(({ objectKey, ...choice }) => ({ ...choice, imageUrl: objectKey ? publicMediaUrl(mediaBaseUrl, objectKey) : null })),
  };
}

/** Locks the Promotion and checks the version the admin loaded; a mismatch answers `409 stale_version` with the current row. */
async function lockedAt(tx: Parameters<typeof repository.lockPromotion>[0], deps: PromotionDeps, id: string, expectedUpdatedAt: string) {
  const record = await repository.lockPromotion(tx, id);
  if (!record) throw notFound();
  if (new Date(expectedUpdatedAt).getTime() !== record.updatedAt.getTime()) throw staleVersion(toRow(record, (deps.now ?? (() => new Date()))()) as unknown as Record<string, unknown>);
  return record;
}

/** The values of `from` that `other` does not hold. A different kind shares nothing, so all of `from` is left. */
function without(from: PromotionTarget, other: PromotionTarget): PromotionTarget | null {
  if (from.kind === "all") return null;
  if (from.kind !== other.kind) return from;
  if (from.kind === "gender" || from.kind === "temperature") return from.value === (other as typeof from).value ? null : from;
  const kept = new Set((other as typeof from).ids);
  const ids = from.ids.filter((id) => !kept.has(id));
  return ids.length > 0 ? { ...from, ids } : null;
}

const namesOf = async (db: Parameters<typeof repository.targetNames>[0], target: PromotionTarget | null) => (target ? (await repository.targetNames(db, target)).map((name) => `${name.fa} / ${name.en}`) : []);

/**
 * Saves a Promotion and its audit event in one transaction. The audit records before and after for each
 * changed field, the target values added and removed by the names they have now, and an image set,
 * replaced or removed with its alt texts before and after. Nothing changed: no write, no audit.
 */
export async function savePromotion(deps: PromotionDeps, context: AuditContext, id: string, body: PromotionSaveBody): Promise<AdminPromotionRow> {
  const target = normalizeTarget(body.target);
  if (!(await repository.targetsExist(deps.db, target))) throw validationFailed({ target: ["invalid"] });
  if (target.kind !== "all" && target.kind !== "gender" && target.kind !== "temperature" && (await repository.targetNames(deps.db, target)).length !== target.ids.length) {
    throw validationFailed({ target: ["invalid"] });
  }
  const subtitleFa = blank(body.subtitleFa);
  const subtitleEn = blank(body.subtitleEn);
  let staged: Promotion | undefined;
  await auditedTransaction(deps.db, context, async (tx) => {
    const current = await lockedAt(tx, deps, id, body.expectedUpdatedAt);
    const applied = await applyOwnerImage(tx, deps.storage, context.actorUserId, { purpose: "promotion", owner: { kind: "promotion", id } }, body);
    staged = applied.promotion;
    const image = applied.image === undefined ? (current.imageMediaObjectId ? { mediaObjectId: current.imageMediaObjectId, altFa: current.imageAltFa!, altEn: current.imageAltEn! } : null) : applied.image;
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
      imageMediaObjectId: image?.mediaObjectId ?? null,
      imageAltFa: image?.altFa ?? null,
      imageAltEn: image?.altEn ?? null,
      targetKind: target.kind,
    };

    const before: Record<string, unknown> = {
      titleFa: current.titleFa,
      titleEn: current.titleEn,
      subtitleFa: current.subtitleFa,
      subtitleEn: current.subtitleEn,
      percentage: current.percentage,
      startsAt: current.startsAt.toISOString(),
      endsAt: current.endsAt.toISOString(),
      enabled: current.enabled,
      showInMarquee: current.showInMarquee,
      showAsBanner: current.showAsBanner,
      targetKind: current.targetKind,
    };
    const after: Record<string, unknown> = {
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
      targetKind: values.targetKind,
    };
    const summary: Record<string, unknown> = {};
    for (const field of Object.keys(after)) if (before[field] !== after[field]) summary[field] = { from: before[field], to: after[field] };

    const currentTarget = await repository.readTarget(tx, id, current.targetKind);
    const removed = await namesOf(tx, without(currentTarget, target));
    const added = await namesOf(tx, without(target, currentTarget));
    if (removed.length > 0) summary.removed = removed;
    if (added.length > 0) summary.added = added;

    const hadImage = current.imageMediaObjectId !== null;
    const hasImage = values.imageMediaObjectId !== null;
    if (hadImage !== hasImage) summary.image = hasImage ? "set" : "removed";
    else if (hadImage && current.imageMediaObjectId !== values.imageMediaObjectId) summary.image = "replaced";
    if (current.imageAltFa !== values.imageAltFa) summary.imageAltFa = { from: current.imageAltFa, to: values.imageAltFa };
    if (current.imageAltEn !== values.imageAltEn) summary.imageAltEn = { from: current.imageAltEn, to: values.imageAltEn };

    // Nothing changed: no write, no new version, no audit event.
    if (Object.keys(summary).length === 0) return { result: undefined, audit: null };

    await repository.clearPromotionTargets(tx, id);
    await repository.updatePromotion(tx, id, values);
    await repository.insertPromotionTargets(tx, id, target);
    return { result: undefined, audit: { action: "promotion.update", entityType: "promotion", entityId: id, changeSummary: summary } };
  });
  if (staged && deps.storage) await discardStagingCopy(deps.storage, staged);
  const record = await repository.findPromotion(deps.db, id);
  if (!record) throw notFound();
  return toRow(record, (deps.now ?? (() => new Date()))());
}

async function setEnabled(deps: PromotionDeps, context: AuditContext, id: string, expectedUpdatedAt: string, enabled: boolean): Promise<AdminPromotionRow> {
  await auditedTransaction(deps.db, context, async (tx) => {
    const current = await lockedAt(tx, deps, id, expectedUpdatedAt);
    if (current.enabled === enabled) throw invalidTransition();
    await repository.setPromotionEnabled(tx, id, enabled);
    return { result: undefined, audit: { action: enabled ? "promotion.enable" : "promotion.disable", entityType: "promotion", entityId: id, changeSummary: { titleFa: current.titleFa, titleEn: current.titleEn } } };
  });
  const record = await repository.findPromotion(deps.db, id);
  if (!record) throw notFound();
  return toRow(record, (deps.now ?? (() => new Date()))());
}

export const enablePromotion = (deps: PromotionDeps, context: AuditContext, id: string, expectedUpdatedAt: string) => setEnabled(deps, context, id, expectedUpdatedAt, true);
export const disablePromotion = (deps: PromotionDeps, context: AuditContext, id: string, expectedUpdatedAt: string) => setEnabled(deps, context, id, expectedUpdatedAt, false);

/** Deletes a Promotion no order line references. A reference (even one written in the race) answers `409 in_use`. */
export async function deletePromotion(deps: PromotionDeps, context: AuditContext, id: string): Promise<void> {
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const current = await repository.lockPromotion(tx, id);
      if (!current) throw notFound();
      if (await repository.isUsedByOrders(tx, id)) throw inUse();
      await repository.deletePromotionRow(tx, id);
      return { result: undefined, audit: { action: "promotion.delete", entityType: "promotion", entityId: id, changeSummary: { titleFa: current.titleFa, titleEn: current.titleEn, percentage: current.percentage } } };
    });
  } catch (error) {
    if (pgCode(error) === "23503") throw inUse();
    throw error;
  }
}
