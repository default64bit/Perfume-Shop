// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BREAKER_THRESHOLD, CREDENTIAL_FAILURE } from "../../shared/constants/admin-channels";
import { createTelegramChannel, setAdminChannels, type AdminNotificationChannel, type ConfiguredAvailability } from "../../server/notifications/admin-channels";
import { runProbes } from "../../server/notifications/channel-health";
import { resolveTelegramConfig } from "../../server/notifications/telegram/config";
import { processDue } from "../../server/notifications/outbox";
import type { DeliveryResult, SmsProvider } from "../../server/notifications/providers";
import { recordNotificationEvent, resolveAttention } from "../../server/services/notification-events.service";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Admin notification channels (notifications spec "Admin notification channels"; matrix N5 to N9), on real PostgreSQL
// with a fake channel adapter: the fan-out at event commit, the re-check at send time, the breaker and its probe, and
// customer SMS staying out of all of it.
dbSuite("admin notification channels", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);

  // The fake adapter: what it says about itself and what it does is set per test.
  const channel = {
    configured: "operational" as ConfiguredAvailability,
    addresses: new Map<string, string | null>(),
    result: (): DeliveryResult => ({ ok: true }),
    probeResult: (): DeliveryResult => ({ ok: true }),
    sent: [] as { address: string; text: string }[],
    probes: 0,
  };
  const fake: AdminNotificationChannel = {
    key: "telegram",
    availability: () => channel.configured,
    addressesFor: async (_db, adminUserId) => { const address = channel.addresses.get(adminUserId); return address ? [address] : []; },
    render: (type, tokens, locale) => `${type}|${locale}|${tokens.join(",")}`,
    send: async (message) => {
      channel.sent.push({ address: message.address, text: message.text });
      return channel.result();
    },
    probe: async () => {
      channel.probes += 1;
      return channel.probeResult();
    },
  };
  const okSms: SmsProvider = { send: async () => ({ ok: true }) };
  const logs: Record<string, unknown>[] = [];
  const work = (sms: SmsProvider = okSms) => processDue({ db: fx.db, sms, channels: [fake], workerId: "w1", sendTimeoutMs: 500, log: (line) => logs.push(line) });

  const run = <T>(body: Parameters<typeof fx.db.transaction<T>>[0]) => fx.db.transaction(body);
  const moderation = (reviewId: string) => ({ kind: "attention", type: "review.awaiting_moderation", ids: { reviewId }, tokens: { perfumeNameFa: "عطر", perfumeNameEn: "Oud" } }) as const;
  const emit = (reviewId = crypto.randomUUID()) => run((tx) => recordNotificationEvent(tx, moderation(reviewId))).then(() => reviewId);
  const rows = () => fx.q("SELECT * FROM notification_outbox WHERE recipient_user_id IS NOT NULL ORDER BY created_at, id");
  const health = async () => (await fx.q("SELECT * FROM notification_channel_health WHERE channel = 'telegram'"))[0];

  /** An admin who can moderate reviews and is reachable on the fake channel. */
  async function moderator(options: { address?: string | null; permissions?: string[] } = {}) {
    const account = await access.admin({ permissions: (options.permissions ?? ["moderate-reviews"]) as never });
    channel.addresses.set(account.id, options.address === undefined ? `chat-${account.id}` : options.address);
    return account;
  }

  beforeEach(() => {
    setAdminChannels([fake]);
    Object.assign(channel, { configured: "operational", result: () => ({ ok: true }), probeResult: () => ({ ok: true }), sent: [], probes: 0 });
    channel.addresses.clear();
    logs.length = 0;
  });
  afterEach(async () => {
    setAdminChannels(null);
    for (const table of ["notification_outbox", "admin_notification_reads", "notifications", "notification_channel_health", "admin_notification_channel_preferences", "admin_notification_settings", "user_roles", "role_permissions", "roles"]) {
      await fx.q(`DELETE FROM ${table}`);
    }
  });

  describe("fan-out at event commit (N5)", () => {
    it("queues one row per admin who holds the permission, is reachable and has the channel on", async () => {
      const [a, b] = [await moderator(), await moderator()];
      await fx.q("INSERT INTO admin_notification_settings (admin_user_id, message_locale) VALUES ($1, 'en')", [b.id]);
      const reviewId = await emit();
      const queued = await rows();
      expect(queued).toHaveLength(2);
      const rowOf = (id: string) => queued.find((row) => row.recipient_user_id === id)!;
      expect(rowOf(a.id)).toMatchObject({ channel: "telegram", event_key: "review.awaiting_moderation", locale: "fa", recipient: channel.addresses.get(a.id), tokens: ["عطر", "Oud"], status: "queued", source_entity_type: "review", source_entity_id: reviewId });
      expect(rowOf(b.id)).toMatchObject({ locale: "en", recipient: channel.addresses.get(b.id) });
      const [notification] = await fx.q("SELECT id FROM notifications");
      expect(rowOf(a.id).dedupe_key).toBe(`telegram:${notification.id}:${channel.addresses.get(a.id)}`);
      expect(rowOf(a.id).notification_id).toBe(notification.id);
    });

    it("creates no row for an admin without the permission, a muted one, an unreachable one or a disabled account", async () => {
      await moderator({ permissions: ["view-orders"] });
      const muted = await moderator();
      await fx.q("INSERT INTO admin_notification_channel_preferences (admin_user_id, channel, enabled) VALUES ($1, 'telegram', false)", [muted.id]);
      await moderator({ address: null });
      const disabled = await moderator();
      await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [disabled.id]);
      const reachable = await moderator();
      await fx.q("INSERT INTO admin_notification_channel_preferences (admin_user_id, channel, enabled) VALUES ($1, 'telegram', true)", [reachable.id]);
      await emit();
      expect((await rows()).map((row) => row.recipient_user_id)).toEqual([reachable.id]);
      expect(await fx.q("SELECT 1 FROM notifications")).toHaveLength(1); // the inbox record is always written
    });

    it("treats a missing preference row as on, and writes nothing new on a replay", async () => {
      await moderator();
      const reviewId = await emit();
      await run((tx) => recordNotificationEvent(tx, moderation(reviewId)));
      expect(await rows()).toHaveLength(1);
    });

    it.each(["not_configured", "disabled"] as const)("creates no row while the channel is %s, but still writes the inbox item", async (state) => {
      await moderator();
      channel.configured = state;
      await emit();
      expect(await rows()).toHaveLength(0);
      expect(await fx.q("SELECT 1 FROM notifications")).toHaveLength(1);
    });

    it("rolls the rows back with the source transaction", async () => {
      await moderator();
      await run(async (tx) => {
        await recordNotificationEvent(tx, moderation(crypto.randomUUID()));
        tx.rollback();
      }).catch(() => undefined);
      expect(await rows()).toHaveLength(0);
    });
  });

  describe("re-check at send time (N6)", () => {
    it("sends a row whose conditions all still hold", async () => {
      const admin = await moderator();
      await emit();
      expect(await work()).toMatchObject({ delivered: 1, skipped: 0 });
      expect(channel.sent).toEqual([{ address: channel.addresses.get(admin.id), text: expect.stringContaining("review.awaiting_moderation|fa|") }]);
      expect((await rows())[0]).toMatchObject({ status: "delivered", attempt_count: 1 });
    });

    const skippedAs = async (category: string) => {
      expect(await work()).toMatchObject({ skipped: 1, delivered: 0 });
      expect(channel.sent).toHaveLength(0);
      expect((await rows())[0]).toMatchObject({ status: "skipped", last_failure_category: category, attempt_count: 0 });
      expect((await rows())[0].skipped_at).not.toBeNull();
    };

    it("skips as recipient_ineligible when the admin lost the permission", async () => {
      const admin = await moderator();
      await emit();
      await fx.q("DELETE FROM role_permissions WHERE role_id IN (SELECT role_id FROM user_roles WHERE user_id = $1)", [admin.id]);
      await skippedAs("recipient_ineligible");
    });

    it("skips as recipient_ineligible when the admin was disabled, lost the binding or moved to another chat", async () => {
      const disabled = await moderator();
      const unbound = await moderator();
      const moved = await moderator();
      await emit();
      await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [disabled.id]);
      channel.addresses.set(unbound.id, null);
      channel.addresses.set(moved.id, "another-chat");
      expect(await work()).toMatchObject({ skipped: 3 });
      expect((await rows()).map((row) => row.last_failure_category)).toEqual(["recipient_ineligible", "recipient_ineligible", "recipient_ineligible"]);
    });

    it("skips as preference_off when the admin muted the channel after the event", async () => {
      const admin = await moderator();
      await emit();
      await fx.q("INSERT INTO admin_notification_channel_preferences (admin_user_id, channel, enabled) VALUES ($1, 'telegram', false)", [admin.id]);
      await skippedAs("preference_off");
    });

    it("skips as resolved_before_send when the task was resolved", async () => {
      await moderator();
      const reviewId = await emit();
      await run((tx) => resolveAttention(tx, attentionDedupeKey("review.awaiting_moderation", { reviewId })));
      await skippedAs("resolved_before_send");
    });

    it("skips as channel_unavailable when the channel went off", async () => {
      await moderator();
      await emit();
      channel.configured = "disabled";
      await skippedAs("channel_unavailable");
    });
  });

  describe("breaker (N7)", () => {
    const failing = (category = "network_error"): (() => DeliveryResult) => () => ({ ok: false, permanent: false, category });

    it("trips after ten consecutive transient failures, closes queued rows and stops creating new ones", async () => {
      for (let i = 0; i < BREAKER_THRESHOLD; i++) await moderator();
      await emit();
      channel.result = failing();
      await work();
      expect(await health()).toMatchObject({ status: "degraded", consecutive_failures: BREAKER_THRESHOLD, last_failure_category: "network_error" });
      expect((await health()).next_probe_at).not.toBeNull();
      expect((await rows()).every((row) => row.status === "skipped" && row.last_failure_category === "channel_unavailable")).toBe(true);
      expect(logs).toContainEqual(expect.objectContaining({ event: "admin_channel_health", channel: "telegram", transition: "degraded" }));
      await emit(); // a new event while degraded
      expect(await rows()).toHaveLength(BREAKER_THRESHOLD);
      expect(await fx.q("SELECT 1 FROM notifications")).toHaveLength(2);
    });

    it("does not trip on nine failures, and a success resets the count", async () => {
      for (let i = 0; i < BREAKER_THRESHOLD - 1; i++) await moderator();
      await emit();
      channel.result = failing();
      await work();
      expect(await health()).toMatchObject({ status: "operational", consecutive_failures: BREAKER_THRESHOLD - 1 });
      await fx.q("UPDATE notification_outbox SET next_attempt_at = now() WHERE status = 'queued'");
      channel.result = () => ({ ok: true });
      await work();
      expect(await health()).toMatchObject({ status: "operational", consecutive_failures: 0 });
    });

    it("trips at once on a credential failure", async () => {
      await moderator();
      await moderator();
      await emit();
      channel.result = () => ({ ok: false, permanent: true, category: CREDENTIAL_FAILURE });
      await work();
      expect(await health()).toMatchObject({ status: "degraded", last_failure_category: CREDENTIAL_FAILURE });
      expect((await rows()).map((row) => row.status).sort()).toEqual(["failed", "skipped"]); // the first send failed for good; the second was closed
    });

    it("ignores a recipient-level refusal: it neither counts nor resets the failures", async () => {
      await moderator();
      await emit();
      channel.result = () => ({ ok: false, permanent: true, category: "recipient_rejected" });
      await work();
      expect(await health()).toBeUndefined();
      expect((await rows())[0]).toMatchObject({ status: "failed", last_failure_category: "recipient_rejected" });
    });

    it("probes only when its time has come, restores on one success, and replays nothing", async () => {
      await moderator();
      await emit();
      channel.result = () => ({ ok: false, permanent: true, category: CREDENTIAL_FAILURE });
      await work();
      const log = (line: Record<string, unknown>) => logs.push(line);
      await runProbes(fx.db, [fake], log);
      expect(channel.probes).toBe(0); // next_probe_at is five minutes away
      await fx.q("UPDATE notification_channel_health SET next_probe_at = now() - interval '1 second'");
      channel.probeResult = failing("provider_unavailable");
      await runProbes(fx.db, [fake], log);
      expect(channel.probes).toBe(1);
      expect(await health()).toMatchObject({ status: "degraded" });
      expect(new Date((await health()).next_probe_at).getTime()).toBeGreaterThan(Date.now() + 4 * 60_000);
      await fx.q("UPDATE notification_channel_health SET next_probe_at = now() - interval '1 second'");
      channel.probeResult = () => ({ ok: true });
      await runProbes(fx.db, [fake], log);
      expect(await health()).toMatchObject({ status: "operational", consecutive_failures: 0, next_probe_at: null });
      expect(logs).toContainEqual(expect.objectContaining({ event: "admin_channel_health", transition: "restored" }));
      expect((await rows())[0].status).not.toBe("queued"); // nothing replayed
      await work();
      expect(channel.sent).toHaveLength(1); // only the one send that tripped the breaker
      await emit();
      expect(await rows()).toHaveLength(2); // new events fan out again
    });

    it("honours retryAfterSeconds without counting it as an extra attempt", async () => {
      await moderator();
      await emit();
      channel.result = () => ({ ok: false, permanent: false, category: "rate_limited", retryAfterSeconds: 1800 });
      await work();
      const [row] = await rows();
      expect(row).toMatchObject({ status: "queued", attempt_count: 1 });
      expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
    });
  });

  describe("kill switch and not configured (N8)", () => {
    const env = { NUXT_TELEGRAM_BOT_TOKEN: "123:abc", NUXT_TELEGRAM_BOT_USERNAME: "shop_bot" };
    const telegram = (extra: Record<string, string> = {}, base: Record<string, string> = env) => createTelegramChannel(resolveTelegramConfig({ ...base, ...extra }));
    it("reports the configured state without calling Telegram", () => {
      expect(telegram().availability()).toBe("operational");
      expect(telegram({ NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED: "false" }).availability()).toBe("disabled");
      expect(telegram({ NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED: "true" }).availability()).toBe("operational");
      expect(telegram({}, { NUXT_TELEGRAM_BOT_USERNAME: "shop_bot" }).availability()).toBe("not_configured");
      expect(telegram({}, { NUXT_TELEGRAM_BOT_TOKEN: "123:abc" }).availability()).toBe("not_configured");
    });
    it("builds the bot link only when a username is configured", () => {
      expect(telegram().connectUrl?.()).toBe("https://t.me/shop_bot?start=connect");
      expect(telegram({}, { NUXT_TELEGRAM_BOT_TOKEN: "x" }).connectUrl?.()).toBeNull();
    });
  });

  describe("customer SMS during a breaker trip (N9)", () => {
    it("is still attempted five times and then failed, never skipped", async () => {
      await fx.q("INSERT INTO notification_channel_health (channel, status, consecutive_failures, next_probe_at) VALUES ('telegram', 'degraded', 10, now() + interval '5 minutes')");
      await fx.q(
        "INSERT INTO notification_outbox (dedupe_key, channel, event_key, locale, recipient, tokens, source_entity_type, source_entity_id) VALUES ('sms-n9','sms','order.paid','fa','+989120000000',ARRAY['1','2'],'order','o1')",
      );
      const failingSms: SmsProvider = { send: async () => ({ ok: false, permanent: false, category: "provider_unavailable" }) };
      for (let attempt = 1; attempt <= 5; attempt++) {
        await fx.q("UPDATE notification_outbox SET next_attempt_at = now() WHERE channel = 'sms' AND status = 'queued'");
        expect(await work(failingSms)).toMatchObject({ skipped: 0 });
      }
      const [row] = await fx.q("SELECT status, attempt_count, last_failure_category, skipped_at FROM notification_outbox WHERE channel = 'sms'");
      expect(row).toMatchObject({ status: "failed", attempt_count: 5, last_failure_category: "provider_unavailable", skipped_at: null });
    });
  });
});

// The admin's own settings (admin-notifications spec "Notification settings page"), through the service.
dbSuite("admin notification settings", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  let bound = false;
  const fake: AdminNotificationChannel = {
    key: "telegram",
    availability: () => "operational",
    addressesFor: async () => (bound ? ["chat-1"] : []),
    render: () => "",
    send: async () => ({ ok: true }),
    probe: async () => ({ ok: true }),
    connectUrl: () => "https://t.me/shop_bot?start=connect",
  };
  const deps = () => ({ db: fx.db, channels: [fake] });
  const audits = () => fx.q("SELECT action, entity_id, change_summary FROM admin_audit_events ORDER BY created_at");

  beforeEach(() => {
    bound = false;
  });
  afterEach(async () => {
    for (const table of ["admin_notification_channel_preferences", "admin_notification_settings", "notification_channel_health", "user_roles", "role_permissions", "roles"]) await fx.q(`DELETE FROM ${table}`);
  });

  it("defaults to on and Persian, and offers the bot link until the admin is connected", async () => {
    const admin = await access.admin({ permissions: [] });
    const { getNotificationSettings } = await import("../../server/services/admin-notification-settings.service");
    expect(await getNotificationSettings(deps(), admin.id)).toEqual({
      locale: "fa",
      channels: [{ key: "telegram", availability: "operational", connected: false, enabled: true, since: null, connectUrl: "https://t.me/shop_bot?start=connect" }],
    });
    bound = true;
    expect((await getNotificationSettings(deps(), admin.id)).channels[0]).toMatchObject({ connected: true, connectUrl: null });
  });

  it("saves only the actor's own choices and audits exactly what changed, with no address", async () => {
    const [admin, other] = [await access.admin({ permissions: [] }), await access.admin({ permissions: [] })];
    const { saveNotificationSettings, getNotificationSettings } = await import("../../server/services/admin-notification-settings.service");
    bound = true;
    const saved = await saveNotificationSettings(deps(), { actorUserId: admin.id }, { channels: { telegram: false }, locale: "en" });
    expect(saved).toMatchObject({ locale: "en", channels: [{ enabled: false }] });
    expect(await getNotificationSettings(deps(), other.id)).toMatchObject({ locale: "fa", channels: [{ enabled: true }] });
    expect(await audits()).toEqual([{ action: "admin_notification_preference.update", entity_id: admin.id, change_summary: { telegram: { from: true, to: false }, locale: { from: "fa", to: "en" } } }]);
    expect(JSON.stringify(await audits())).not.toContain("chat-1");
  });

  it("writes and audits nothing when nothing changed", async () => {
    const admin = await access.admin({ permissions: [] });
    const { saveNotificationSettings } = await import("../../server/services/admin-notification-settings.service");
    await saveNotificationSettings(deps(), { actorUserId: admin.id }, { channels: { telegram: true }, locale: "fa" });
    expect(await audits()).toEqual([]);
    expect(await fx.q("SELECT 1 FROM admin_notification_channel_preferences")).toHaveLength(0);
  });

  it("reports a degraded channel with when it went down", async () => {
    const admin = await access.admin({ permissions: [] });
    await fx.q("INSERT INTO notification_channel_health (channel, status, since, consecutive_failures, next_probe_at) VALUES ('telegram','degraded','2026-10-01T10:00:00Z',10, now())");
    const { getNotificationSettings } = await import("../../server/services/admin-notification-settings.service");
    expect((await getNotificationSettings(deps(), admin.id)).channels[0]).toMatchObject({ availability: "degraded", since: "2026-10-01T10:00:00.000Z" });
  });
});
