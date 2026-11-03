import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { PromotionTarget } from "../../shared/schemas/admin-promotions";
import type { PromotionStatus } from "../../shared/utils/promotion-status";
import type { Executor } from "../database/types";
import { brands, mediaObjects, occasions, orderItems, perfumeImages, perfumeOccasions, perfumeScentNotes, perfumes, promotionTargets, promotions, scentNotes } from "../database/schema";

export interface PromotionRecord {
  id: string;
  titleFa: string;
  titleEn: string;
  percentage: number;
  startsAt: Date;
  endsAt: Date;
  enabled: boolean;
  targetKind: "all" | "perfume" | "brand" | "note" | "occasion" | "gender" | "temperature";
  targetCount: number;
  targetValue: string | null;
  /** True once an order line remembers this Promotion: it can be disabled but no longer deleted. */
  usedByOrders: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PromotionValues {
  titleFa: string;
  titleEn: string;
  subtitleFa: string | null;
  subtitleEn: string | null;
  percentage: number;
  startsAt: Date;
  endsAt: Date;
  enabled: boolean;
  showInMarquee: boolean;
  showAsBanner: boolean;
  imageMediaObjectId: string | null;
  imageAltFa: string | null;
  imageAltEn: string | null;
  targetKind: PromotionRecord["targetKind"];
}

// A select from one table renders its columns without the table name, so inside a correlated subquery a bare
// `promotions.id` would name the inner table's own id. The qualified name keeps it pointing at the outer row.
const outerId = sql.raw('"promotions"."id"');

const columns = {
  id: promotions.id,
  titleFa: promotions.titleFa,
  titleEn: promotions.titleEn,
  percentage: promotions.percentage,
  startsAt: promotions.startsAt,
  endsAt: promotions.endsAt,
  enabled: promotions.enabled,
  targetKind: promotions.targetKind,
  targetCount: sql<number>`(SELECT count(*)::int FROM ${promotionTargets} WHERE ${promotionTargets.promotionId} = ${outerId})`.mapWith(Number),
  targetValue: sql<string | null>`(SELECT COALESCE(${promotionTargets.gender}::text, ${promotionTargets.temperature}::text) FROM ${promotionTargets} WHERE ${promotionTargets.promotionId} = ${outerId} LIMIT 1)`,
  usedByOrders: sql<boolean>`EXISTS (SELECT 1 FROM ${orderItems} WHERE ${orderItems.promotionId} = ${outerId})`,
  createdAt: promotions.createdAt,
  updatedAt: promotions.updatedAt,
};

export interface PromotionListFilters {
  /** `%text%` with LIKE metacharacters escaped, matched case-insensitively against either title. */
  pattern?: string;
  status?: PromotionStatus;
}

function statusCondition(status: PromotionStatus, now: Date): SQL {
  const at = sql`${now.toISOString()}::timestamptz`;
  switch (status) {
    case "disabled":
      return sql`NOT ${promotions.enabled}`;
    case "scheduled":
      return sql`(${promotions.enabled} AND ${at} < ${promotions.startsAt})`;
    case "ended":
      return sql`(${promotions.enabled} AND ${at} >= ${promotions.endsAt})`;
    default:
      return sql`(${promotions.enabled} AND ${at} >= ${promotions.startsAt} AND ${at} < ${promotions.endsAt})`;
  }
}

/** A list row also carries its image (the card view shows it); the detail adds the rest of the dialog's fields. */
export interface PromotionListRecord extends PromotionRecord {
  imageMediaObjectId: string | null;
  imageAltFa: string | null;
  imageAltEn: string | null;
  imageObjectKey: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
}

const imageColumns = {
  imageMediaObjectId: promotions.imageMediaObjectId,
  imageAltFa: promotions.imageAltFa,
  imageAltEn: promotions.imageAltEn,
  imageObjectKey: mediaObjects.objectKey,
  imageWidth: mediaObjects.width,
  imageHeight: mediaObjects.height,
};

/** Newest first, then id, so two Promotions saved in one step stay in a stable order. */
export async function listPromotions(db: Executor, filters: PromotionListFilters, page: { offset: number; limit: number }, now: Date): Promise<{ rows: PromotionListRecord[]; total: number }> {
  const conditions = [
    filters.pattern ? or(ilike(promotions.titleFa, filters.pattern), ilike(promotions.titleEn, filters.pattern)) : undefined,
    filters.status ? statusCondition(filters.status, now) : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = conditions.length ? and(...conditions) : undefined;
  const [rows, [counted]] = await Promise.all([
    db
      .select({ ...columns, ...imageColumns })
      .from(promotions)
      .leftJoin(mediaObjects, eq(promotions.imageMediaObjectId, mediaObjects.id))
      .where(where)
      .orderBy(desc(promotions.createdAt), desc(promotions.id))
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(promotions).where(where),
  ]);
  return { rows, total: counted?.total ?? 0 };
}

export async function findPromotion(db: Executor, id: string): Promise<PromotionRecord | undefined> {
  const [row] = await db.select(columns).from(promotions).where(eq(promotions.id, id)).limit(1);
  return row;
}

export async function insertPromotion(tx: Executor, values: PromotionValues, createdBy: string): Promise<string> {
  const [row] = await tx.insert(promotions).values({ ...values, createdBy }).returning({ id: promotions.id });
  return row!.id;
}

export async function insertPromotionTargets(tx: Executor, promotionId: string, target: PromotionTarget): Promise<void> {
  if (target.kind === "all") return;
  const kind = target.kind;
  const rows =
    target.kind === "gender"
      ? [{ promotionId, targetKind: kind, gender: target.value }]
      : target.kind === "temperature"
        ? [{ promotionId, targetKind: kind, temperature: target.value }]
        : target.ids.map((id) => ({
            promotionId,
            targetKind: kind,
            ...(kind === "perfume" ? { perfumeId: id } : kind === "brand" ? { brandId: id } : kind === "note" ? { scentNoteId: id } : { occasionId: id }),
          }));
  await tx.insert(promotionTargets).values(rows);
}

/** Published perfumes the target would cover, available or not. Drafts and archived perfumes are not counted. */
export async function countPublishedMatches(db: Executor, target: PromotionTarget): Promise<number> {
  const conditions: SQL[] = [eq(perfumes.status, "published")];
  if (target.kind === "perfume") conditions.push(inArray(perfumes.id, target.ids));
  else if (target.kind === "brand") conditions.push(inArray(perfumes.brandId, target.ids));
  else if (target.kind === "note") {
    conditions.push(sql`EXISTS (SELECT 1 FROM ${perfumeScentNotes} WHERE ${perfumeScentNotes.perfumeId} = ${perfumes.id} AND ${perfumeScentNotes.scentNoteId} IN (${sql.join(target.ids.map((id) => sql`${id}`), sql`, `)}))`);
  } else if (target.kind === "occasion") {
    conditions.push(sql`EXISTS (SELECT 1 FROM ${perfumeOccasions} WHERE ${perfumeOccasions.perfumeId} = ${perfumes.id} AND ${perfumeOccasions.occasionId} IN (${sql.join(target.ids.map((id) => sql`${id}`), sql`, `)}))`);
  } else if (target.kind === "gender") {
    const genders = target.value === "women" ? ["women", "both"] : target.value === "men" ? ["men", "both"] : ["both"];
    conditions.push(inArray(perfumes.gender, genders as ("women" | "men" | "both")[]));
  } else if (target.kind === "temperature") conditions.push(eq(perfumes.temperature, target.value));
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(perfumes).where(and(...conditions));
  return row?.total ?? 0;
}

const GENDER_NAMES = {
  women: { fa: "زنانه (زنانه و یونیسکس)", en: "Women (women and unisex)" },
  men: { fa: "مردانه (مردانه و یونیسکس)", en: "Men (men and unisex)" },
  both: { fa: "فقط یونیسکس", en: "Unisex only" },
} as const;
const TEMPERATURE_NAMES = {
  cold: { fa: "سرد", en: "Cold" },
  warm: { fa: "گرم", en: "Warm" },
} as const;

/** The bilingual names the chosen values have right now, in the order they were sent. Missing ids are omitted. */
export async function targetNames(db: Executor, target: PromotionTarget): Promise<{ fa: string; en: string }[]> {
  if (target.kind === "all") return [];
  if (target.kind === "gender") return [GENDER_NAMES[target.value]];
  if (target.kind === "temperature") return [TEMPERATURE_NAMES[target.value]];
  if (target.ids.length === 0) return [];
  if (target.kind === "perfume") {
    const rows = await db.select({ id: perfumes.id, nameFa: perfumes.nameFa, nameEn: perfumes.nameEn, status: perfumes.status }).from(perfumes).where(inArray(perfumes.id, target.ids));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return target.ids.flatMap((id) => {
      const row = byId.get(id);
      if (!row || row.status === "draft") return [];
      return [{ fa: row.nameFa ?? row.nameEn ?? "", en: row.nameEn ?? row.nameFa ?? "" }];
    });
  }
  const table = target.kind === "brand" ? brands : target.kind === "note" ? scentNotes : occasions;
  const rows = await db.select({ id: table.id, nameFa: table.nameFa, nameEn: table.nameEn }).from(table).where(inArray(table.id, target.ids));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return target.ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [{ fa: row.nameFa ?? row.nameEn, en: row.nameEn }] : [];
  });
}

/** True when every id exists and, for perfumes, none of them is a draft. */
export async function targetsExist(db: Executor, target: PromotionTarget): Promise<boolean> {
  if (target.kind === "all" || target.kind === "gender" || target.kind === "temperature") return true;
  if (target.kind === "perfume") {
    const rows = await db.select({ id: perfumes.id, status: perfumes.status }).from(perfumes).where(inArray(perfumes.id, target.ids));
    return rows.length === target.ids.length && rows.every((row) => row.status !== "draft");
  }
  const table = target.kind === "brand" ? brands : target.kind === "note" ? scentNotes : occasions;
  const rows = await db.select({ id: table.id }).from(table).where(inArray(table.id, target.ids));
  return rows.length === target.ids.length;
}


/** Everything the dialog edits, with the image's object key so the caller can build its public URL. */
export interface PromotionDetailRecord extends PromotionListRecord {
  subtitleFa: string | null;
  subtitleEn: string | null;
  showInMarquee: boolean;
  showAsBanner: boolean;
}

const detailColumns = {
  ...columns,
  subtitleFa: promotions.subtitleFa,
  subtitleEn: promotions.subtitleEn,
  showInMarquee: promotions.showInMarquee,
  showAsBanner: promotions.showAsBanner,
  ...imageColumns,
};

export async function findPromotionDetail(db: Executor, id: string): Promise<PromotionDetailRecord | undefined> {
  const [row] = await db.select(detailColumns).from(promotions).leftJoin(mediaObjects, eq(promotions.imageMediaObjectId, mediaObjects.id)).where(eq(promotions.id, id)).limit(1);
  return row;
}

/** Locks the row until the transaction ends, so two saves (or a save and a delete) of one Promotion take turns. */
export async function lockPromotion(tx: Executor, id: string): Promise<PromotionDetailRecord | undefined> {
  const [row] = await tx.select({ id: promotions.id }).from(promotions).where(eq(promotions.id, id)).for("update").limit(1);
  return row ? findPromotionDetail(tx, id) : undefined;
}

/** The Promotion's saved target as the schema describes it, so a save can compare it with the new one. */
export async function readTarget(db: Executor, id: string, kind: PromotionRecord["targetKind"]): Promise<PromotionTarget> {
  if (kind === "all") return { kind };
  const rows = await db.select({ perfumeId: promotionTargets.perfumeId, brandId: promotionTargets.brandId, scentNoteId: promotionTargets.scentNoteId, occasionId: promotionTargets.occasionId, gender: promotionTargets.gender, temperature: promotionTargets.temperature }).from(promotionTargets).where(eq(promotionTargets.promotionId, id));
  if (kind === "gender") return { kind, value: rows[0]!.gender! };
  if (kind === "temperature") return { kind, value: rows[0]!.temperature! };
  const ids = rows.map((row) => (kind === "perfume" ? row.perfumeId : kind === "brand" ? row.brandId : kind === "note" ? row.scentNoteId : row.occasionId)!);
  return { kind, ids };
}

export async function updatePromotion(tx: Executor, id: string, values: PromotionValues): Promise<void> {
  await tx.update(promotions).set(values).where(eq(promotions.id, id));
}

export async function setPromotionEnabled(tx: Executor, id: string, enabled: boolean): Promise<void> {
  await tx.update(promotions).set({ enabled }).where(eq(promotions.id, id));
}

/** The target rows go first: they reference the Promotion's kind, so the kind can only change once none are left. */
export async function clearPromotionTargets(tx: Executor, id: string): Promise<void> {
  await tx.delete(promotionTargets).where(eq(promotionTargets.promotionId, id));
}

/** True when any order line references the Promotion. */
export async function isUsedByOrders(tx: Executor, id: string): Promise<boolean> {
  const [row] = await tx.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.promotionId, id)).limit(1);
  return row !== undefined;
}

export async function deletePromotionRow(tx: Executor, id: string): Promise<void> {
  await tx.delete(promotions).where(eq(promotions.id, id));
}

/** The chosen perfumes, brands, notes or occasions with both names, in the order the ids are given, for the edit dialog. */
export async function targetChoices(db: Executor, target: PromotionTarget): Promise<{ id: string; fa: string; en: string; archived: boolean; objectKey: string | null }[]> {
  if (target.kind === "all" || target.kind === "gender" || target.kind === "temperature" || target.ids.length === 0) return [];
  if (target.kind === "perfume") {
    const rows = await db.select({ id: perfumes.id, nameFa: perfumes.nameFa, nameEn: perfumes.nameEn, status: perfumes.status }).from(perfumes).where(inArray(perfumes.id, target.ids));
    const images = await db
      .select({ perfumeId: perfumeImages.perfumeId, objectKey: mediaObjects.objectKey })
      .from(perfumeImages)
      .innerJoin(mediaObjects, eq(perfumeImages.mediaObjectId, mediaObjects.id))
      .where(inArray(perfumeImages.perfumeId, target.ids))
      .orderBy(perfumeImages.perfumeId, sql`${perfumeImages.isPrimary} DESC`, perfumeImages.position, perfumeImages.id);
    const keyOf = new Map<string, string>();
    for (const image of images) if (!keyOf.has(image.perfumeId)) keyOf.set(image.perfumeId, image.objectKey);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return target.ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [{ id, fa: row.nameFa ?? row.nameEn ?? "", en: row.nameEn ?? row.nameFa ?? "", archived: row.status === "archived", objectKey: keyOf.get(id) ?? null }] : [];
    });
  }
  // Occasions carry no picture; brands and scent notes do.
  if (target.kind === "occasion") {
    const rows = await db.select({ id: occasions.id, nameFa: occasions.nameFa, nameEn: occasions.nameEn }).from(occasions).where(inArray(occasions.id, target.ids));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return target.ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [{ id, fa: row.nameFa ?? row.nameEn, en: row.nameEn, archived: false, objectKey: null }] : [];
    });
  }
  const table = target.kind === "brand" ? brands : scentNotes;
  const rows = await db
    .select({ id: table.id, nameFa: table.nameFa, nameEn: table.nameEn, objectKey: mediaObjects.objectKey })
    .from(table)
    .leftJoin(mediaObjects, eq(table.imageMediaObjectId, mediaObjects.id))
    .where(inArray(table.id, target.ids));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return target.ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [{ id, fa: row.nameFa ?? row.nameEn, en: row.nameEn, archived: false, objectKey: row.objectKey }] : [];
  });
}
