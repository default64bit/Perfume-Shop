import { randomUUID } from "node:crypto";
import { closeSync, openSync, utimesSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../database/schema";
import { purgeExpiredPayloads, processDue } from "../notifications/outbox";
import { purgeContactMessages } from "../services/contact-message-retention.service";
import { purgeStalePushSubscriptions } from "../services/push-subscription-retention.service";
import { purgeOtpSendEvents } from "../services/otp-send-events-retention.service";
import { createExpiryTick } from "./expiry-tick";
import { createPushChannel } from "../notifications/push/channel";
import { resolvePushConfig } from "../notifications/push/config";
import { createTelegramChannel } from "../notifications/admin-channels";
import { createBot } from "../notifications/telegram/bot";
import { createBotApiClient } from "../notifications/telegram/client";
import { resolveTelegramConfig } from "../notifications/telegram/config";
import { createPacer } from "../notifications/telegram/pacer";
import { runTelegramBot } from "../notifications/telegram/poller";
import { runProbes } from "../notifications/channel-health";
import { emptyEnglishSlotWarnings, kavenegarSettingsFromEnv } from "../notifications/kavenegar";
import { allowMockSmsInProduction, effectiveSmsProvider, MOCK_SMS_PRODUCTION_WARNING, resolveSmsProvider, smsStartupWarning } from "../notifications/providers";

// Notification outbox worker (separate Compose process). Delivers queued SMS/Telegram rows after the business
// transaction committed; a transport failure never changes order/payment/refund state. Its second duty is the
// one-minute payment-intent expiry tick (ADR-0027); one heartbeat covers both.
const HEARTBEAT_FILE = process.env.WORKER_HEARTBEAT_FILE || "/tmp/worker-heartbeat";
const POLL_MS = Number(process.env.WORKER_POLL_MS || 2_000);
const PURGE_EVERY_MS = 60 * 60 * 1_000;

const log = (line: Record<string, unknown>) => console.log(JSON.stringify({ time: new Date().toISOString(), service: "notification-worker", ...line }));

function heartbeat() {
  const now = new Date();
  try {
    utimesSync(HEARTBEAT_FILE, now, now);
  } catch {
    closeSync(openSync(HEARTBEAT_FILE, "w"));
  }
}

const databaseUrl = process.env.DATABASE_URL || process.env.NUXT_DATABASE_URL;
if (!databaseUrl) {
  log({ level: "error", event: "config_error", message: "DATABASE_URL is required" });
  process.exit(1);
}

let sms;
// The worker's own cut-off sits just above the adapter's timeout, so the adapter always answers first.
let smsSendTimeoutMs: number | undefined;
try {
  const kavenegar = kavenegarSettingsFromEnv(process.env);
  if (effectiveSmsProvider(process.env.NUXT_SMS_PROVIDER, process.env.NUXT_APP_ENV) === "kavenegar") {
    smsSendTimeoutMs = kavenegar.timeoutMs + 5_000;
    for (const message of emptyEnglishSlotWarnings(kavenegar.templates)) log({ level: "warn", event: "config_warning", message });
  }
  const warning = smsStartupWarning(effectiveSmsProvider(process.env.NUXT_SMS_PROVIDER, process.env.NUXT_APP_ENV), process.env.NUXT_APP_ENV);
  if (warning) log({ level: "warn", event: "config_warning", message: warning });
  const allowMockInProduction = allowMockSmsInProduction(process.env.NUXT_SMS_ALLOW_MOCK_IN_PRODUCTION);
  if (allowMockInProduction && process.env.NUXT_APP_ENV === "production" && effectiveSmsProvider(process.env.NUXT_SMS_PROVIDER, process.env.NUXT_APP_ENV) === "mock") {
    log({ level: "warn", event: "config_warning", message: MOCK_SMS_PRODUCTION_WARNING });
  }
  sms = resolveSmsProvider(process.env.NUXT_SMS_PROVIDER, process.env.NUXT_APP_ENV, log, { kavenegar, allowMockInProduction });
} catch (error) {
  log({ level: "error", event: "config_error", message: error instanceof Error ? error.message : "invalid SMS configuration" });
  process.exit(1);
}

const pool = new Pool({ connectionString: databaseUrl, application_name: "perfume-shop-notification-worker" });
const db = drizzle(pool, { schema, casing: "snake_case" });
const workerId = `worker-${randomUUID()}`;
let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    log({ level: "info", event: "shutdown_requested", signal });
    stopping = true;
  });
}

// The Telegram bot is optional: a missing or bad setup is logged by key (never by value) and the channel is simply
// not configured. Neither this nor the poller below can stop the worker or its readiness.
const telegram = resolveTelegramConfig();
for (const message of telegram.errors) log({ level: "error", event: "config_error", channel: "telegram", message });
const telegramClient = createBotApiClient({ token: telegram.token, apiBaseUrl: telegram.apiBaseUrl, proxyUrl: telegram.proxyUrl, timeoutMs: telegram.timeoutMs });
const telegramPacer = createPacer();
// Push is optional too: bad VAPID settings are logged by key (never by value) and the channel is not configured.
const push = resolvePushConfig();
for (const message of push.errors) log({ level: "error", event: "config_error", channel: "push", message });
const channels = [createTelegramChannel(telegram, { client: telegramClient, pacer: telegramPacer }), createPushChannel(push)];
for (const channel of channels) {
  const state = channel.availability();
  if (state !== "operational") log({ level: "info", event: "admin_channel_unavailable", channel: channel.key, state });
}

// Updates are received by long polling in their own concurrent loop, so the 2 s outbox loop below never waits on it.
const stopPolling = new AbortController();
const polling =
  telegram.state === "operational"
    ? runTelegramBot({
        pool,
        db,
        config: telegram,
        client: telegramClient,
        bot: createBot({ db, client: telegramClient, siteUrl: process.env.NUXT_PUBLIC_SITE_URL, username: telegram.username, log, pacer: telegramPacer, hashSecret: process.env.NUXT_IP_HASH_SECRET }),
        log,
        signal: stopPolling.signal,
      })
    : Promise.resolve();

const expiryTick = createExpiryTick({ db, now: () => new Date(), log });

log({ level: "info", event: "started", workerId });
let lastPurge = 0;
while (!stopping) {
  heartbeat();
  await expiryTick(); // never throws: a failure is logged and the notification loop carries on
  try {
    await runProbes(db, channels, log); // a degraded channel is tried again every five minutes; nothing is replayed
    const summary = await processDue({ db, sms, channels, workerId, log, sendTimeoutMs: smsSendTimeoutMs, siteUrl: process.env.NUXT_PUBLIC_SITE_URL });
    if (summary.claimed) log({ level: "info", event: "batch", ...summary });
    if (Date.now() - lastPurge > PURGE_EVERY_MS) {
      lastPurge = Date.now();
      const purged = await purgeExpiredPayloads(db);
      if (purged) log({ level: "info", event: "retention_purge", purged });
      const contact = await purgeContactMessages({ db, now: () => new Date() });
      if (contact.purged) log({ level: "info", event: "contact_message_purge", ...contact });
      const otpSends = await purgeOtpSendEvents({ db, now: () => new Date() });
      if (otpSends) log({ level: "info", event: "otp_send_event_purge", purged: otpSends });
      const pushDevices = await purgeStalePushSubscriptions({ db, now: () => new Date() });
      if (pushDevices) log({ level: "info", event: "push_subscription_purge", purged: pushDevices });
    }
  } catch (error) {
    log({ level: "error", event: "loop_error", message: error instanceof Error ? error.name : "error" });
  }
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
}
stopPolling.abort();
await Promise.race([polling, new Promise((resolve) => setTimeout(resolve, 5_000).unref())]);
telegramClient.close();
await pool.end();
log({ level: "info", event: "stopped" });
