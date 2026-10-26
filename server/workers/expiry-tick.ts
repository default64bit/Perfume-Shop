import { randomUUID } from "node:crypto";
import type { Db } from "../database/types";
import { expireDueIntents, type ExpirySummary } from "../services/payment-expiry.service";

export const EXPIRY_INTERVAL_MS = 60_000;

export interface ExpiryTickDeps {
  db: Db;
  now: () => Date;
  log: (line: Record<string, unknown>) => void;
  /** Runs the expiry; the real service unless a test replaces it. */
  expire?: (deps: { db: Db; now: () => Date }) => Promise<ExpirySummary>;
  intervalMs?: number;
  newCorrelationId?: () => string;
}

/**
 * The worker's second duty (ADR-0027): called on every loop iteration, it runs the expiry service at
 * most once per interval. Every run logs one line with its own correlation id; a failure is logged
 * and never thrown, so it cannot stop the notification loop or the heartbeat. The first call runs at
 * once, so a restarted worker catches up immediately.
 */
export function createExpiryTick({ db, now, log, expire = expireDueIntents, intervalMs = EXPIRY_INTERVAL_MS, newCorrelationId = randomUUID }: ExpiryTickDeps) {
  let lastRun: number | null = null;
  return async function tick(): Promise<ExpirySummary | null> {
    const at = now().getTime();
    if (lastRun !== null && at - lastRun < intervalMs) return null;
    lastRun = at;
    const correlationId = newCorrelationId();
    try {
      const summary = await expire({ db, now });
      // Quiet when nothing was due; the heartbeat already shows the worker is alive.
      if (summary.expired || summary.noCallbackCases || summary.unknownCases) log({ level: "info", event: "intent_expiry", correlationId, ...summary });
      return summary;
    } catch (error) {
      log({ level: "error", event: "intent_expiry_error", correlationId, message: error instanceof Error ? error.name : "error" });
      return null;
    }
  };
}
