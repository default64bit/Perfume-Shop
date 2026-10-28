import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { PromotionTarget } from "../../shared/schemas/admin-promotions";
import type { PromotionStatus } from "../../shared/utils/promotion-status";
import type { Executor } from "../database/types";
import { brands, occasions, perfumeOccasions, perfumeScentNotes, perfumes, promotionTargets, promotions, scentNotes } from "../database/schema";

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

const columns = {
  id: promotions.id,
  titleFa: promotions.titleFa,
  titleEn: promotions.titleEn,
  percentage: promotions.percentage,
  startsAt: promotions.startsAt,
  endsAt: promotions.endsAt,
  enabled: promotions.enabled,
  targetKind: promotions.targetKind,
  targetCount: sql<number>`(SELECT count(*)::int FROM ${promotionTargets} WHERE ${promotionTargets.promotionId} = ${promotions.id})`.mapWith(Number),
  targetValue: sql<string | null>`(SELECT COALESCE(${promotionTargets.gender}::text, ${promotionTargets.temperature}::text) FROM ${promotionTargets} WHERE ${promotionTargets.promotionId} = ${promotions.id} LIMIT 1)`,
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

/** Newest first, then id, so two Promotions saved in one step stay in a stable order. */
export async function listPromotions(db: Executor, filters: PromotionListFilters, page: { offset: number; limit: number }, now: Date) {
  const conditions = [
    filters.pattern ? or(ilike(promotions.titleFa, filters.pattern), ilike(promotions.titleEn, filters.pattern)) : undefined,
    filters.status ? statusCondition(filters.status, now) : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = conditions.length ? and(...conditions) : undefined;
  const [rows, [counted]] = await Promise.all([
    db.select(columns).from(promotions).where(where).orderBy(desc(promotions.createdAt), desc(promotions.id)).limit(page.limit).offset(page.offset),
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

