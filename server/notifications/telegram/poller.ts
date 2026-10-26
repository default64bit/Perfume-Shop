import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Db } from "../../database/types";
import { CREDENTIAL_FAILURE } from "../../../shared/constants/admin-channels";
import { BOT_COMMANDS } from "../../../shared/constants/telegram-copy";
import { TELEGRAM_POLL_LOCK_NAMESPACE } from "../../../shared/constants/telegram";
import { applyOutcome, type SendOutcome } from "../../repositories/admin-channels.repository";
import { reportTransition, type HealthLog } from "../channel-health";
import type { Bot, TelegramUpdate } from "./bot";
import type { BotApiClient } from "./client";
import type { TelegramConfig } from "./config";

// Receiving updates (.specs/telegram-bot/spec.md "Updates by long polling in the worker"). Long polling only, behind a
// small `TelegramUpdateSource` so a webhook source can be added later. The polling loop is its own concurrent async loop
// in the worker; a PostgreSQL advisory lock keyed by the token guarantees one consumer, and a crash or an outage is
// caught, logged, fed into the channel health record and retried with backoff. Nothing here can stop the worker.

export interface TelegramUpdateSource {
  /** Delivers updates to `onUpdate` until `signal` aborts. Never rejects: failures are reported through `onOutcome`. */
  run(onUpdate: (update: TelegramUpdate) => Promise<void>, signal: AbortSignal): Promise<void>;
}

type Sleep = (ms: number, signal: AbortSignal) => Promise<void>;
const sleepUnlessAborted: Sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });

export const BACKOFF_START_MS = 1_000;
export const BACKOFF_MAX_MS = 60_000;

export interface PollingSourceDeps {
  client: BotApiClient;
  pollTimeoutSeconds: number;
  timeoutMs: number;
  log: HealthLog;
  /** Folds a poll outcome into the channel's health: a failure counts toward the breaker, the first success after one restores it. */
  onOutcome?: (outcome: SendOutcome) => Promise<void>;
  sleep?: Sleep;
}

export function createLongPollingSource(deps: PollingSourceDeps): TelegramUpdateSource {
  const sleep = deps.sleep ?? sleepUnlessAborted;
  return {
    async run(onUpdate, signal) {
      // The offset lives in memory; handlers are idempotent, and Telegram redelivers what was not acknowledged.
      let offset = 0;
      let backoff = BACKOFF_START_MS;
      let failing = false;
      const fail = async (outcome: SendOutcome, category: string, wait: number) => {
        failing = true;
        deps.log({ level: "error", event: "telegram_poll_failed", category });
        await deps.onOutcome?.(outcome).catch(() => undefined);
        await sleep(wait, signal);
        backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
      };
      while (!signal.aborted) {
        const result = await deps.client.call(
          "getUpdates",
          { offset, timeout: deps.pollTimeoutSeconds, allowed_updates: ["message"] },
          // The HTTP timeout must exceed the long-poll wait.
          { timeoutMs: deps.pollTimeoutSeconds * 1_000 + deps.timeoutMs, signal },
        );
        if (signal.aborted) return;
        if (result.kind === "network_error") {
          await fail({ kind: "transient", category: "network_error" }, "network_error", backoff);
          continue;
        }
        const { status, body } = result.answer;
        const parsed = body as { ok?: boolean; result?: TelegramUpdate[]; parameters?: { retry_after?: number } } | null;
        if (status === 401) {
          await fail({ kind: "credential", category: CREDENTIAL_FAILURE }, CREDENTIAL_FAILURE, BACKOFF_MAX_MS);
          continue;
        }
        if (status !== 200 || !parsed?.ok || !Array.isArray(parsed.result)) {
          // 409 is another consumer of this token outside our lock; 429 carries its own wait.
          const category = status === 409 ? "poll_conflict" : status === 429 ? "rate_limited" : "provider_unavailable";
          const wait = status === 429 && parsed?.parameters?.retry_after ? Math.max(backoff, parsed.parameters.retry_after * 1_000) : backoff;
          await fail({ kind: "transient", category }, category, wait);
          continue;
        }
        if (failing) {
          failing = false;
          backoff = BACKOFF_START_MS;
          await deps.onOutcome?.({ kind: "success" }).catch(() => undefined);
        }
        for (const update of parsed.result) {
          if (typeof update.update_id === "number") offset = Math.max(offset, update.update_id + 1);
          try {
            await onUpdate(update);
          } catch {
            // One bad update never stops the loop; its text can hold a chat, so only the fact is logged.
            deps.log({ level: "error", event: "telegram_update_failed" });
          }
        }
      }
    },
  };
}

/** The per-token advisory lock key: two int4s, a namespace and the first four bytes of the token's hash. */
export function pollLockKey(token: string): [number, number] {
  return [TELEGRAM_POLL_LOCK_NAMESPACE, createHash("sha256").update(token).digest().readInt32BE(0)];
}

export interface RunnerDeps {
  pool: Pool;
  db: Db;
  config: TelegramConfig;
  client: BotApiClient;
  bot: Bot;
  log: HealthLog;
  signal: AbortSignal;
  /** How long a worker that did not get the lock waits before trying again. */
  retryLockMs?: number;
  sleep?: Sleep;
}

/**
 * Runs the bot for the life of the worker: take the advisory lock (a second worker does not poll and tries again
 * later, so it can take over), set up the bot once, poll until aborted, release. Never rejects.
 */
export async function runTelegramBot(deps: RunnerDeps): Promise<void> {
  const { config, pool, db, signal } = deps;
  const sleep = deps.sleep ?? sleepUnlessAborted;
  const [namespace, key] = pollLockKey(config.token);
  const onOutcome = async (outcome: SendOutcome) => reportTransition(await applyOutcome(db, "telegram", outcome), "telegram", outcome.kind === "success" ? null : outcome.category, deps.log);

  while (!signal.aborted) {
    let holder = null as PoolClient | null;
    let locked = false;
    try {
      holder = await pool.connect();
      const lost = new AbortController();
      holder.on("error", () => lost.abort());
      const { rows } = await holder.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1::int, $2::int) AS locked", [namespace, key]);
      if (rows[0]?.locked) {
        locked = true;
        deps.log({ level: "info", event: "telegram_poller_started" });
        await setUp(deps);
        const stop = AbortSignal.any([signal, lost.signal]);
        await createLongPollingSource({ client: deps.client, pollTimeoutSeconds: config.pollTimeoutSeconds, timeoutMs: config.timeoutMs, log: deps.log, onOutcome, sleep }).run((update) => deps.bot.handleUpdate(update), stop);
      }
    } catch (error) {
      // The error class only: a message can carry a connection string or the token's URL.
      deps.log({ level: "error", event: "telegram_poller_crashed", error: error instanceof Error ? error.name : "error" });
    } finally {
      // A connection that held the lock is destroyed, never pooled: ending the session is what frees the lock for sure.
      holder?.release(locked ? true : undefined);
    }
    await sleep(deps.retryLockMs ?? 30_000, signal);
  }
}

/** One-time bot setup by the lock holder: drop any webhook (it blocks `getUpdates`) and register the commands per language. Best effort. */
async function setUp(deps: RunnerDeps): Promise<void> {
  const calls: [string, Record<string, unknown>][] = [
    ["deleteWebhook", {}],
    ["setMyCommands", { commands: BOT_COMMANDS.en }],
    ["setMyCommands", { commands: BOT_COMMANDS.en, language_code: "en" }],
    ["setMyCommands", { commands: BOT_COMMANDS.fa, language_code: "fa" }],
  ];
  for (const [method, payload] of calls) {
    const result = await deps.client.call(method, payload);
    if (result.kind === "network_error" || result.answer.status !== 200) deps.log({ level: "warn", event: "telegram_setup_failed", method });
  }
}
