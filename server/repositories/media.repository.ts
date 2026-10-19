import { and, eq, gt, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { brands, mediaObjects, perfumeImages, scentNotes } from "../database/schema";

export type MediaPurpose = "brand" | "scent-note" | "product";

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

export type MediaOwner = { kind: "brand" | "scent-note"; id: string };

/** The records that reference the object: `owners` lists which of brand, scent note or perfume image holds it. */
export async function findMediaOwners(db: Executor, mediaId: string): Promise<{ kind: "brand" | "scent-note" | "perfume-image"; id: string }[]> {
  const [brandRows, noteRows, imageRows] = await Promise.all([
    db.select({ id: brands.id }).from(brands).where(eq(brands.imageMediaObjectId, mediaId)),
    db.select({ id: scentNotes.id }).from(scentNotes).where(eq(scentNotes.imageMediaObjectId, mediaId)),
    db.select({ id: perfumeImages.id }).from(perfumeImages).where(eq(perfumeImages.mediaObjectId, mediaId)),
  ]);
  return [
    ...brandRows.map((row) => ({ kind: "brand" as const, id: row.id })),
    ...noteRows.map((row) => ({ kind: "scent-note" as const, id: row.id })),
    ...imageRows.map((row) => ({ kind: "perfume-image" as const, id: row.id })),
  ];
}

export async function setMediaPublic(db: Executor, id: string, objectKey: string): Promise<void> {
  await db.update(mediaObjects).set({ bucket: "public", objectKey }).where(eq(mediaObjects.id, id));
}
