import { and, asc, desc, eq, gt, isNull, lt, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Executor } from "../database/types";
import { contactMessages, users } from "../database/schema";
import type { ContactMessageStatus } from "../../shared/constants/database-enums";
import { CONTACT_MESSAGE_EXCERPT_MAX } from "../../shared/schemas/admin-contact-messages";

export interface NewContactMessage {
  userId: string | null;
  givenName: string;
  familyName: string;
  phoneE164: string;
  body: string;
  locale: "fa" | "en";
  ipHash: string;
  tokenId: string;
  createdAt: Date;
}

export async function tokenIsUsed(db: Executor, tokenId: string): Promise<boolean> {
  const [row] = await db.select({ id: contactMessages.id }).from(contactMessages).where(eq(contactMessages.tokenId, tokenId)).limit(1);
  return row !== undefined;
}

/**
 * Serialises submissions that share an address, a phone or an account until the transaction ends, so the counts
 * below cannot be raced past their limit. The keys are taken in a fixed order, which keeps two submissions from
 * waiting on each other.
 */
export async function lockSubmissionKeys(tx: Executor, keys: readonly string[]): Promise<void> {
  for (const key of [...new Set(keys)].sort()) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`contact:${key}`}, 0))`);
}

export interface WindowCounts {
  lastHour: number;
  lastDay: number;
}

/** Stored messages by one key in the last hour and the last day (a purged row has no key left, so it no longer counts). */
export async function countSince(
  db: Executor,
  by: { ipHash: string } | { phoneE164: string } | { userId: string },
  now: Date,
): Promise<WindowCounts> {
  const column = "ipHash" in by ? contactMessages.ipHash : "phoneE164" in by ? contactMessages.phoneE164 : contactMessages.userId;
  const value = "ipHash" in by ? by.ipHash : "phoneE164" in by ? by.phoneE164 : by.userId;
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({
      lastHour: sql<number>`count(*) FILTER (WHERE ${contactMessages.createdAt} > ${hourAgo})::int`,
      lastDay: sql<number>`count(*)::int`,
    })
    .from(contactMessages)
    .where(and(eq(column, value), gt(contactMessages.createdAt, dayAgo)));
  return row ?? { lastHour: 0, lastDay: 0 };
}

/** Stores a message; undefined when the token id was already used (a retry, or a concurrent duplicate). */
export async function insertMessage(tx: Executor, message: NewContactMessage): Promise<string | undefined> {
  const [row] = await tx.insert(contactMessages).values(message).onConflictDoNothing({ target: contactMessages.tokenId }).returning({ id: contactMessages.id });
  return row?.id;
}

export interface PurgeCounts {
  handled: number;
  unhandled: number;
}

/**
 * Removes the personal details of messages past their retention clock: handled before `handledBefore`, or still
 * new and received before `receivedBefore`. A row keeps its id, language, status and timestamps. The purged-time
 * guard makes a rerun, and a run that waited on another one's row locks, skip rows that are already done.
 */
export async function purgePersonalDetails(tx: Executor, cutoffs: { handledBefore: Date; receivedBefore: Date; now: Date }): Promise<PurgeCounts> {
  const t = contactMessages;
  const rows = await tx
    .update(t)
    .set({ givenName: null, familyName: null, phoneE164: null, body: null, ipHash: null, userId: null, personalPurgedAt: cutoffs.now })
    .where(
      and(
        isNull(t.personalPurgedAt),
        or(and(eq(t.status, "handled"), lt(t.handledAt, cutoffs.handledBefore)), and(eq(t.status, "new"), lt(t.createdAt, cutoffs.receivedBefore))),
      ),
    )
    .returning({ status: t.status });
  const handled = rows.filter((r) => r.status === "handled").length;
  return { handled, unhandled: rows.length - handled };
}

// --- the admin Messages list (admin-shop-content spec "Messages tab") -------------------------------------------

export interface MessageListFilters {
  status: ContactMessageStatus;
  /** An exact sender phone (`+98...`); takes precedence over `pattern`. */
  phoneE164?: string;
  /** `%text%` with LIKE metacharacters escaped, already normalized; matched against the names and the text. */
  pattern?: string;
}

export interface MessageListRow {
  id: string;
  status: ContactMessageStatus;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string | null;
  signedIn: boolean;
  excerpt: string | null;
  locale: "fa" | "en";
  createdAt: Date;
  handledAt: Date | null;
  handlerId: string | null;
  handlerGivenName: string | null;
  handlerFamilyName: string | null;
  personalPurgedAt: Date | null;
}

const handlers = alias(users, "contact_message_handlers");

// The same normalization as `normalizeSearchText` (shared/utils/search-normalize.ts), applied to the stored text:
// NFKD, drop Latin and Arabic marks, tatweel and ZWNJ, unify Yeh and Kaf, map Arabic-Indic and Persian digits, lowercase,
// collapse whitespace. A message has no stored search column (its personal details are purged), so the stored side is
// normalized in the query; the list is one small status slice.
const NORMALIZE_DROP = "[\u0300-\u036f\u064b-\u065f\u0670\u0640\u200c]";
const NORMALIZE_FROM = "يىئك٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
const NORMALIZE_TO = "ییی" + "ک" + "0123456789" + "0123456789";
const normalized = (column: SQLWrapper) =>
  sql`regexp_replace(lower(translate(regexp_replace(normalize(${column}, NFKD), ${NORMALIZE_DROP}, '', 'g'), ${NORMALIZE_FROM}, ${NORMALIZE_TO})), '[[:space:]]+', ' ', 'g')`;

const filtersToWhere = (f: MessageListFilters): SQL => {
  const t = contactMessages;
  const textMatch = f.pattern
    ? or(sql`${normalized(t.givenName)} LIKE ${f.pattern}`, sql`${normalized(t.familyName)} LIKE ${f.pattern}`, sql`${normalized(t.body)} LIKE ${f.pattern}`)
    : undefined;
  return and(eq(t.status, f.status), f.phoneE164 ? eq(t.phoneE164, f.phoneE164) : textMatch)!;
};

/** New is first in first out; Handled shows the latest handled first. */
const orderFor = (status: ContactMessageStatus): SQL[] =>
  status === "new" ? [asc(contactMessages.createdAt), asc(contactMessages.id)] : [desc(contactMessages.handledAt), desc(contactMessages.id)];

/** One page of a status slice. Served by `contact_messages_status_created_idx` when nothing is searched. */
export async function listMessages(db: Executor, filters: MessageListFilters, page: { offset: number; limit: number }): Promise<MessageListRow[]> {
  const t = contactMessages;
  return db
    .select({
      id: t.id,
      status: t.status,
      givenName: t.givenName,
      familyName: t.familyName,
      phoneE164: t.phoneE164,
      signedIn: sql<boolean>`${t.userId} IS NOT NULL`,
      excerpt: sql<string | null>`left(${t.body}, ${CONTACT_MESSAGE_EXCERPT_MAX})`,
      locale: t.locale,
      createdAt: t.createdAt,
      handledAt: t.handledAt,
      handlerId: handlers.id,
      handlerGivenName: handlers.givenName,
      handlerFamilyName: handlers.familyName,
      personalPurgedAt: t.personalPurgedAt,
    })
    .from(t)
    .leftJoin(handlers, eq(handlers.id, t.handledBy))
    .where(filtersToWhere(filters))
    .orderBy(...orderFor(filters.status))
    .limit(page.limit)
    .offset(page.offset);
}

/** The size of the filtered status slice, to place a page past the end on the last page. */
export async function countFiltered(db: Executor, filters: MessageListFilters): Promise<number> {
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(contactMessages).where(filtersToWhere(filters));
  return row?.total ?? 0;
}

/** Every message in each status, uncut by the search. */
export async function countByStatus(db: Executor): Promise<{ new: number; handled: number }> {
  const [row] = await db
    .select({
      new: sql<number>`count(*) FILTER (WHERE ${contactMessages.status} = 'new')::int`,
      handled: sql<number>`count(*) FILTER (WHERE ${contactMessages.status} = 'handled')::int`,
    })
    .from(contactMessages);
  return { new: row?.new ?? 0, handled: row?.handled ?? 0 };
}

/** The menu badge: messages that are new and whose personal details are still there. */
export async function countNewUnpurged(db: Executor): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(contactMessages)
    .where(and(eq(contactMessages.status, "new"), isNull(contactMessages.personalPurgedAt)));
  return row?.total ?? 0;
}

/** When the longest-waiting new, unpurged message arrived. Null when none waits. */
export async function oldestNewUnpurgedSince(db: Executor): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`min(${contactMessages.createdAt})`.mapWith((value) => (value === null ? null : new Date(value as string))) })
    .from(contactMessages)
    .where(and(eq(contactMessages.status, "new"), isNull(contactMessages.personalPurgedAt)));
  return row?.at ?? null;
}

// --- one message: the Sheet and Mark as handled -------------------------------------------------------------------

export interface MessageDetailRow extends Omit<MessageListRow, "excerpt" | "signedIn"> {
  body: string | null;
  userId: string | null;
}

/** One message with its handler's name, or undefined for an unknown id. */
export async function findMessage(db: Executor, id: string): Promise<MessageDetailRow | undefined> {
  const t = contactMessages;
  const [row] = await db
    .select({
      id: t.id,
      status: t.status,
      givenName: t.givenName,
      familyName: t.familyName,
      phoneE164: t.phoneE164,
      body: t.body,
      userId: t.userId,
      locale: t.locale,
      createdAt: t.createdAt,
      handledAt: t.handledAt,
      handlerId: handlers.id,
      handlerGivenName: handlers.givenName,
      handlerFamilyName: handlers.familyName,
      personalPurgedAt: t.personalPurgedAt,
    })
    .from(t)
    .leftJoin(handlers, eq(handlers.id, t.handledBy))
    .where(eq(t.id, id))
    .limit(1);
  return row;
}

/** Locks one message until the transaction ends, so two admins cannot both handle it. */
export async function lockMessage(tx: Executor, id: string): Promise<{ id: string; status: ContactMessageStatus } | undefined> {
  const [row] = await tx.select({ id: contactMessages.id, status: contactMessages.status }).from(contactMessages).where(eq(contactMessages.id, id)).for("update").limit(1);
  return row;
}

export async function applyHandled(tx: Executor, id: string, by: { handledBy: string; at: Date }): Promise<void> {
  await tx.update(contactMessages).set({ status: "handled", handledBy: by.handledBy, handledAt: by.at }).where(eq(contactMessages.id, id));
}
