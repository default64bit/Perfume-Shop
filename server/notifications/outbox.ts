import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../database/schema";
import type { DeliveryResult, SmsProvider, TelegramSender } from "./providers";

type Db = NodePgDatabase<typeof schema>;
type OutboxRow = typeof schema.notificationOutbox.$inferSelect;

export const MAX_ATTEMPTS = 5;
/** Delay before the next attempt after the Nth failed attempt (bounded backoff; the 5th failure is terminal). */
export const BACKOFF_SECONDS = [60, 300, 900, 3600];
export const LEASE_SECONDS = 120;
export const SEND_TIMEOUT_MS = 10_000;
export const DELIVERED_RETENTION_DAYS = 90;
export const FAILED_RETENTION_DAYS = 180;
/** A skipped admin-channel row is retained like a delivered one, counted from when it was skipped. */
export const SKIPPED_RETENTION_DAYS = DELIVERED_RETENTION_DAYS;

export interface WorkerDeps {
  db: Db;
  sms: SmsProvider;
  telegram: TelegramSender;
  workerId: string;
  sendTimeoutMs?: number;
}

/**
 * Atomically claims due rows (queued, or claimed with an expired lease from a crashed worker). `FOR UPDATE SKIP
 * LOCKED` guarantees two workers never claim the same row.
 */
export async function claimDue(db: Db, workerId: string, limit = 20): Promise<OutboxRow[]> {
  const result = await db.execute(sql`
    UPDATE notification_outbox
    SET status = 'claimed', leased_by = ${workerId}, leased_until = now() + make_interval(secs => ${LEASE_SECONDS})
    WHERE id IN (
      SELECT id FROM notification_outbox
      WHERE (status = 'queued' AND next_attempt_at <= now())
         OR (status = 'claimed' AND leased_until < now())
      ORDER BY next_attempt_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`);
  const ids = result.rows.map((row) => String((row as { id: string }).id));
  if (!ids.length) return [];
  return db.select().from(schema.notificationOutbox).where(inArray(schema.notificationOutbox.id, ids));
}

async function attempt(row: OutboxRow, deps: WorkerDeps): Promise<DeliveryResult> {
  const missingSmsLocale = row.channel === "sms" && !row.locale;
  if (!row.recipient || missingSmsLocale) return { ok: false, permanent: true, category: "payload_missing" };
  const tokens = row.tokens ?? [];
  if (tokens.length > 3) return { ok: false, permanent: true, category: "too_many_tokens" };
  const timeout = new Promise<DeliveryResult>((resolve) =>
    setTimeout(() => resolve({ ok: false, permanent: false, category: "timeout" }), deps.sendTimeoutMs ?? SEND_TIMEOUT_MS).unref(),
  );
  const send =
    row.channel === "sms"
      ? deps.sms.send({ eventKey: row.eventKey, locale: row.locale!, recipient: row.recipient, tokens })
      : deps.telegram.send({ eventKey: row.eventKey, locale: row.locale, chatId: row.recipient, tokens });
  try {
    return await Promise.race([send, timeout]);
  } catch {
    // Never persist the error text: provider errors can echo recipients or credentials.
    return { ok: false, permanent: false, category: "provider_error" };
  }
}

/** Records the outcome. Delivery state is independent of the source business state, which is never touched. */
async function settle(row: OutboxRow, result: DeliveryResult, db: Db) {
  const attempts = row.attemptCount + 1;
  const table = schema.notificationOutbox;
  const cleared = { leasedUntil: null, leasedBy: null };
  if (result.ok) {
    await db.update(table).set({ ...cleared, status: "delivered", deliveredAt: sql`now()`, attemptCount: attempts, lastFailureCategory: null }).where(eq(table.id, row.id));
    return "delivered" as const;
  }
  if (result.permanent || attempts >= MAX_ATTEMPTS) {
    await db.update(table).set({ ...cleared, status: "failed", terminalFailedAt: sql`now()`, attemptCount: Math.min(attempts, MAX_ATTEMPTS), lastFailureCategory: result.category }).where(eq(table.id, row.id));
    return "failed" as const;
  }
  const delay = BACKOFF_SECONDS[attempts - 1] ?? BACKOFF_SECONDS.at(-1)!;
  await db.update(table).set({ ...cleared, status: "queued", attemptCount: attempts, lastFailureCategory: result.category, nextAttemptAt: sql`now() + make_interval(secs => ${delay})` }).where(eq(table.id, row.id));
  return "retry" as const;
}

export async function processDue(deps: WorkerDeps, limit = 20) {
  const rows = await claimDue(deps.db, deps.workerId, limit);
  const summary = { claimed: rows.length, delivered: 0, failed: 0, retry: 0 };
  for (const row of rows) {
    const outcome = await settle(row, await attempt(row, deps), deps.db);
    summary[outcome] += 1;
  }
  return summary;
}

/**
 * Clears destination/payload values after the retention window, keeping idempotency and delivery metadata.
 * Idempotent and safe to rerun; never touches in-system notifications or business records.
 */
export async function purgeExpiredPayloads(db: Db) {
  const table = schema.notificationOutbox;
  const purged = await db
    .update(table)
    .set({ recipient: null, tokens: null, payloadPurgedAt: sql`now()` })
    .where(
      and(
        isNull(table.payloadPurgedAt),
        sql`((${table.status} = 'delivered' AND ${table.deliveredAt} < now() - make_interval(days => ${DELIVERED_RETENTION_DAYS}))
          OR (${table.status} = 'failed' AND ${table.terminalFailedAt} < now() - make_interval(days => ${FAILED_RETENTION_DAYS}))
          OR (${table.status} = 'skipped' AND ${table.skippedAt} < now() - make_interval(days => ${SKIPPED_RETENTION_DAYS})))`,
      ),
    )
    .returning({ id: table.id });
  return purged.length;
}


