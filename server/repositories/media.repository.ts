import { and, asc, eq, gt, lt, sql, type SQL } from "drizzle-orm";
import type { MediaPurpose } from "../../shared/constants/database-enums";
import type { Executor } from "../database/types";
import { blogArticleMedia, blogArticles, brands, mediaObjects, orderItems, perfumeImages, promotions, scentNotes, shopAbout } from "../database/schema";

export type { MediaPurpose };

export interface MediaRecord {
  id: string;
  bucket: "private" | "public";
  objectKey: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  purpose: MediaPurpose | null;
  uploadedByUserId: string | null;
}

const columns = {
  id: mediaObjects.id,
  bucket: mediaObjects.bucket,
  objectKey: mediaObjects.objectKey,
  mimeType: mediaObjects.mimeType,
  byteSize: mediaObjects.byteSize,
  width: mediaObjects.width,
  height: mediaObjects.height,
  purpose: mediaObjects.purpose,
  uploadedByUserId: mediaObjects.uploadedByUserId,
};

export async function findMedia(db: Executor, id: string): Promise<MediaRecord | undefined> {
  const [row] = await db.select(columns).from(mediaObjects).where(eq(mediaObjects.id, id));
  return row as MediaRecord | undefined;
}

export async function insertMedia(db: Executor, values: Omit<MediaRecord, "id">): Promise<MediaRecord> {
  const [row] = await db.insert(mediaObjects).values(values).returning(columns);
  return row as MediaRecord;
}

/** How many uploads the admin registered in the last minute (the rate-limit input). */
export async function countRecentUploads(db: Executor, userId: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - 60_000);
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(mediaObjects)
    .where(and(eq(mediaObjects.uploadedByUserId, userId), gt(mediaObjects.createdAt, since)));
  return row?.total ?? 0;
}

/** Who may keep an object that is already attached: the brand, scent note, About record, Promotion, Blog article, or the perfume whose image it is. */
export type MediaOwner = { kind: "brand" | "scent-note" | "perfume" | "about" | "promotion" | "blog-article"; id: string };

/** The records that reference the object: `owners` lists which of brand, scent note, perfume image, About, Promotion or Blog article holds it. */
export async function findMediaOwners(
  db: Executor,
  mediaId: string,
): Promise<{ kind: "brand" | "scent-note" | "perfume-image" | "about" | "promotion" | "blog-article"; id: string; perfumeId?: string }[]> {
  const [brandRows, noteRows, imageRows, aboutRows, promotionRows, blogCoverRows, blogInlineRows] = await Promise.all([
    db.select({ id: brands.id }).from(brands).where(eq(brands.imageMediaObjectId, mediaId)),
    db.select({ id: scentNotes.id }).from(scentNotes).where(eq(scentNotes.imageMediaObjectId, mediaId)),
    db.select({ id: perfumeImages.id, perfumeId: perfumeImages.perfumeId }).from(perfumeImages).where(eq(perfumeImages.mediaObjectId, mediaId)),
    db.select({ id: shopAbout.id }).from(shopAbout).where(eq(shopAbout.heroImageMediaObjectId, mediaId)),
    db.select({ id: promotions.id }).from(promotions).where(eq(promotions.imageMediaObjectId, mediaId)),
    db.select({ id: blogArticles.id }).from(blogArticles).where(eq(blogArticles.coverMediaObjectId, mediaId)),
    db.select({ articleId: blogArticleMedia.articleId }).from(blogArticleMedia).where(eq(blogArticleMedia.mediaObjectId, mediaId)),
  ]);
  return [
    ...brandRows.map((row) => ({ kind: "brand" as const, id: row.id })),
    ...noteRows.map((row) => ({ kind: "scent-note" as const, id: row.id })),
    ...imageRows.map((row) => ({ kind: "perfume-image" as const, id: row.id, perfumeId: row.perfumeId })),
    ...aboutRows.map((row) => ({ kind: "about" as const, id: String(row.id) })),
    ...promotionRows.map((row) => ({ kind: "promotion" as const, id: row.id })),
    ...blogCoverRows.map((row) => ({ kind: "blog-article" as const, id: row.id })),
    ...blogInlineRows.map((row) => ({ kind: "blog-article" as const, id: row.articleId })),
  ];
}

export async function setMediaPublic(db: Executor, id: string, objectKey: string): Promise<void> {
  await db.update(mediaObjects).set({ bucket: "public", objectKey }).where(eq(mediaObjects.id, id));
}

/** True when no brand, scent note, perfume image, About hero, Promotion, Blog article cover/inline image or order line references the media object (checked in SQL, so a delete can re-check it atomically). */
const unreferenced = (): SQL => sql`NOT EXISTS (SELECT 1 FROM ${brands} WHERE ${brands.imageMediaObjectId} = ${mediaObjects.id})
  AND NOT EXISTS (SELECT 1 FROM ${scentNotes} WHERE ${scentNotes.imageMediaObjectId} = ${mediaObjects.id})
  AND NOT EXISTS (SELECT 1 FROM ${perfumeImages} WHERE ${perfumeImages.mediaObjectId} = ${mediaObjects.id})
  AND NOT EXISTS (SELECT 1 FROM ${shopAbout} WHERE ${shopAbout.heroImageMediaObjectId} = ${mediaObjects.id})
  AND NOT EXISTS (SELECT 1 FROM ${orderItems} WHERE ${orderItems.imageMediaObjectId} = ${mediaObjects.id})
  AND NOT EXISTS (SELECT 1 FROM ${promotions} WHERE ${promotions.imageMediaObjectId} = ${mediaObjects.id})
  AND NOT EXISTS (SELECT 1 FROM ${blogArticles} WHERE ${blogArticles.coverMediaObjectId} = ${mediaObjects.id})
  AND NOT EXISTS (SELECT 1 FROM ${blogArticleMedia} WHERE ${blogArticleMedia.mediaObjectId} = ${mediaObjects.id})`;

/** Objects nothing references that were registered before `olderThan` (oldest first): abandoned uploads and detached images. */
export async function findUnreferencedMedia(db: Executor, query: { olderThan: Date; limit: number }): Promise<MediaRecord[]> {
  const rows = await db
    .select(columns)
    .from(mediaObjects)
    .where(and(lt(mediaObjects.createdAt, query.olderThan), unreferenced()))
    .orderBy(asc(mediaObjects.createdAt), asc(mediaObjects.id))
    .limit(query.limit);
  return rows as MediaRecord[];
}

/**
 * Deletes a registry row only if nothing references it at this moment (the check and the delete are
 * one statement, and the foreign keys still stand behind it). Returns where the object lives so the
 * caller can delete it from storage afterwards, or null when it was kept.
 */
export async function deleteMediaIfUnreferenced(db: Executor, id: string): Promise<{ bucket: "private" | "public"; objectKey: string } | null> {
  try {
    const rows = await db
      .delete(mediaObjects)
      .where(and(eq(mediaObjects.id, id), unreferenced()))
      .returning({ bucket: mediaObjects.bucket, objectKey: mediaObjects.objectKey });
    return rows[0] ?? null;
  } catch (error) {
    // A reference appeared between the check and the delete: the foreign key refused it, so it stays.
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "23503" || code === "23001") return null;
    throw error;
  }
}
