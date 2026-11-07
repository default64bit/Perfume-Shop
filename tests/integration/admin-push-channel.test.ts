// @vitest-environment node
import webpush from "web-push";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { CREDENTIAL_FAILURE } from "../../shared/constants/admin-channels";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { setAdminChannels, type AdminNotificationChannel } from "../../server/notifications/admin-channels";
import { runProbes } from "../../server/notifications/channel-health";
import { processDue } from "../../server/notifications/outbox";
import type { SmsProvider } from "../../server/notifications/providers";
import { createPushChannel } from "../../server/notifications/push/channel";
import { resolvePushConfig } from "../../server/notifications/push/config";
import { upsertSubscription } from "../../server/repositories/admin-push-subscriptions.repository";
import { recordNotificationEvent, resolveAttention } from "../../server/services/notification-events.service";
import { createAccessFactory } from "../fixtures/access-factory";
import { startFakePush, type FakePush } from "../fixtures/fake-push";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The browser push admin channel (notifications spec "Browser push channel for admins" and "Testing push without a
// real push service") on real PostgreSQL, against a local fake push service that decrypts every payload with the test
// subscription's keys and answers error codes on demand. CI never contacts a real push service.
dbSuite("admin push channel", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  const vapid = webpush.generateVAPIDKeys();
  let fake: FakePush;
  let push: AdminNotificationChannel;
  const logs: Record<string, unknown>[] = [];
  const okSms: SmsProvider = { send: async () => ({ ok: true }) };

  // A second channel on the same registry, so "Telegram is unaffected" is observable.
  const telegramSent: string[] = [];
  const telegram: AdminNotificationChannel = {
    key: "telegram",
    availability: () => "operational",
    addressesFor: async (_db, adminUserId) => [`chat-${adminUserId.slice(0, 6)}`],
    render: (type) => type,
    send: async (message) => {
      telegramSent.push(message.address);
      return { ok: true };
    },
    probe: async () => ({ ok: true }),
  };

  const work = (sms: SmsProvider = okSms, channels: AdminNotificationChannel[] = [push, telegram]) =>
    processDue({ db: fx.db, sms, channels, workerId: "w1", sendTimeoutMs: 2_000, siteUrl: "https://shop.example.ir", log: (line) => logs.push(line) });
  const run = <T>(body: Parameters<typeof fx.db.transaction<T>>[0]) => fx.db.transaction(body);
  const moderation = (reviewId: string) => ({ kind: "attention", type: "review.awaiting_moderation", ids: { reviewId }, tokens: { perfumeNameFa: "عطر", perfumeNameEn: "Oud" } }) as const;
  const emit = (reviewId = crypto.randomUUID()) => run((tx) => recordNotificationEvent(tx, moderation(reviewId))).then(() => reviewId);
  const pushRows = () => fx.q("SELECT * FROM notification_outbox WHERE channel = 'push' ORDER BY created_at, id");
  const health = async () => (await fx.q("SELECT * FROM notification_channel_health WHERE channel = 'push'"))[0];
  const devices = (adminId: string) => fx.q("SELECT * FROM admin_push_subscriptions WHERE admin_user_id = $1 ORDER BY created_at", [adminId]);

  let sequence = 0;
  async function moderator() {
    return access.admin({ permissions: ["moderate-reviews"] });
  }
  async function device(adminUserId: string, endpoint?: string) {
    const subscription = fake.subscribe();
    const row = await upsertSubscription(fx.db, {
      adminUserId,
      endpoint: endpoint ?? subscription.endpoint,
      p256dh: subscription.p256dh,
      auth: subscription.auth,
      localeScope: "fa",
      deviceLabel: `Chrome on Linux ${++sequence}`,
    });
    return { id: row.id, ...subscription };
  }

  beforeAll(async () => {
    fake = await startFakePush();
  });
  afterAll(async () => {
    await fake.close();
  });
  beforeEach(() => {
    fake.clear();
    logs.length = 0;
    telegramSent.length = 0;
    push = createPushChannel(resolvePushConfig({ NUXT_VAPID_PUBLIC_KEY: vapid.publicKey, NUXT_VAPID_PRIVATE_KEY: vapid.privateKey, NUXT_VAPID_SUBJECT: "mailto:ops@shop.example.ir" }), {
      probeEndpoint: `${fake.url}/fcm/send/made-up-token`,
    });
    setAdminChannels([push, telegram]);
  });
  afterEach(async () => {
    setAdminChannels(null);
    for (const table of ["notification_outbox", "admin_notification_reads", "notifications", "notification_channel_health", "admin_notification_channel_preferences", "admin_notification_settings", "admin_push_subscriptions", "user_roles", "role_permissions", "roles"]) {
      await fx.q(`DELETE FROM ${table}`);
    }
  });

  it("sends one push per device, encrypted, with the spec headers and payload", async () => {
    const admin = await moderator();
    const [first, second] = [await device(admin.id), await device(admin.id)];
    await fx.q("INSERT INTO admin_notification_settings (admin_user_id, message_locale) VALUES ($1, 'en')", [admin.id]);
    await emit();

    const rows = await pushRows();
    const [notification] = await fx.q("SELECT id FROM notifications");
    expect(rows.map((row) => row.recipient).sort()).toEqual([first.id, second.id].sort());
    expect(rows.map((row) => row.dedupe_key).sort()).toEqual([first.id, second.id].map((id) => `push:${notification.id}:${id}`).sort());
    expect(rows.every((row) => row.locale === "en" && row.recipient_user_id === admin.id)).toBe(true);

    expect(await work()).toMatchObject({ delivered: 3 }); // two push rows and the Telegram one
    expect(fake.requests).toHaveLength(2);
    expect(new Set(fake.requests.map((request) => request.path))).toEqual(new Set([new URL(first.endpoint).pathname, new URL(second.endpoint).pathname]));
    for (const request of fake.requests) {
      expect(request.decrypted).toBe(true);
      expect(request.payload).toEqual({
        notificationId: notification.id,
        title: "Review waiting for moderation",
        body: expect.stringContaining("Oud"),
        link: expect.stringMatching(/^https:\/\/shop\.example\.ir\/en\/admin\/reviews\?review=/),
        locale: "en",
        dir: "ltr",
        unread: 1,
        mustShow: false,
      });
      expect(request.headers).toMatchObject({ urgency: "high", ttl: "43200", topic: "review-awaiting_moderation", "content-encoding": "aes128gcm" });
      expect(request.headers.authorization).toMatch(new RegExp(`^vapid t=[\\w.-]+, k=${vapid.publicKey}$`));
    }
    const stamped = await fx.q("SELECT last_success_at, last_failure_at FROM admin_push_subscriptions");
    expect(stamped.every((row) => row.last_success_at !== null && row.last_failure_at === null)).toBe(true);
  });

  it("renders a Persian message right to left", async () => {
    const admin = await moderator();
    await device(admin.id);
    await emit();
    await work();
    expect(fake.requests[0]!.payload).toMatchObject({ locale: "fa", dir: "rtl", title: expect.stringContaining("نظر") });
  });

  it("creates no row for an unsubscribed admin, a muted one or a channel that is not configured", async () => {
    const none = await moderator();
    const muted = await moderator();
    await device(muted.id);
    await fx.q("INSERT INTO admin_notification_channel_preferences (admin_user_id, channel, enabled) VALUES ($1, 'push', false)", [muted.id]);
    await emit();
    expect(await pushRows()).toHaveLength(0);
    expect(none.id).toBeTruthy();

    setAdminChannels([createPushChannel(resolvePushConfig({})), telegram]);
    const other = await moderator();
    await device(other.id);
    await emit();
    expect(await pushRows()).toHaveLength(0);
    expect(await fx.q("SELECT 1 FROM notifications")).toHaveLength(2); // the inbox item is always written
  });

  it("skips as preference_off when the admin muted push after the event", async () => {
    const admin = await moderator();
    await device(admin.id);
    await emit();
    await fx.q("INSERT INTO admin_notification_channel_preferences (admin_user_id, channel, enabled) VALUES ($1, 'push', false)", [admin.id]);
    await work();
    expect((await pushRows())[0]).toMatchObject({ status: "skipped", last_failure_category: "preference_off" });
    expect(fake.requests).toHaveLength(0);
  });

  it("skips as resolved_before_send when the item was resolved, and as recipient_ineligible when the device is gone", async () => {
    const admin = await moderator();
    const gone = await device(admin.id);
    const reviewId = await emit();
    await run((tx) => resolveAttention(tx, attentionDedupeKey("review.awaiting_moderation", { reviewId })));
    await work();
    expect((await pushRows())[0]).toMatchObject({ status: "skipped", last_failure_category: "resolved_before_send" });

    await emit();
    await fx.q("DELETE FROM admin_push_subscriptions WHERE id = $1", [gone.id]);
    await fx.q("UPDATE notification_outbox SET next_attempt_at = now()");
    await work();
    expect((await pushRows()).at(-1)).toMatchObject({ status: "skipped", last_failure_category: "recipient_ineligible" });
    expect(fake.requests).toHaveLength(0);
  });

  it("deletes and audits only the device the push service reports gone, and keeps pushing to the other", async () => {
    const admin = await moderator();
    const gone = await device(admin.id);
    const kept = await device(admin.id);
    fake.script({ status: 410 }, gone.endpoint);
    await emit();
    await work();

    const remaining = await devices(admin.id);
    expect(remaining.map((row) => row.id)).toEqual([kept.id]);
    const rows = await pushRows();
    expect(rows.find((row) => row.recipient === gone.id)).toMatchObject({ status: "failed", last_failure_category: "recipient_rejected", attempt_count: 1 });
    expect(rows.find((row) => row.recipient === kept.id)).toMatchObject({ status: "delivered" });
    const audits = await fx.q("SELECT * FROM admin_audit_events WHERE action = 'admin_push_subscription.delete'");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actor_user_id: null, entity_type: "admin_push_subscription", entity_id: gone.id, outcome: "success" });
    expect(audits[0].change_summary).toEqual({ adminId: admin.id, deviceLabel: expect.stringContaining("Chrome on Linux"), localeScope: "fa", reason: "push_service_rejected" });
    expect(await health()).toMatchObject({ status: "operational", consecutive_failures: 0 }); // a gone device never counts toward the breaker

    await emit();
    await work();
    expect(fake.requests.filter((request) => request.path === new URL(kept.endpoint).pathname)).toHaveLength(2);
  });

  it("trips the breaker at once on 401, skips queued push rows, and leaves Telegram and customer SMS alone", async () => {
    const admin = await moderator();
    await device(admin.id);
    await device(admin.id);
    fake.script({ status: 401 });
    await emit();
    await fx.q(
      "INSERT INTO notification_outbox (dedupe_key, channel, event_key, locale, recipient, tokens, source_entity_type, source_entity_id) VALUES ('sms-push-401','sms','order.paid','fa','+989120000000',ARRAY['1','2'],'order','o1')",
    );
    const summary = await work();
    expect(await health()).toMatchObject({ status: "degraded", last_failure_category: CREDENTIAL_FAILURE });
    expect((await pushRows()).map((row) => row.status).sort()).toEqual(["failed", "skipped"]);
    expect(logs).toContainEqual(expect.objectContaining({ event: "admin_channel_health", channel: "push", transition: "degraded" }));
    expect(telegramSent).toHaveLength(1);
    expect(await fx.q("SELECT status FROM notification_outbox WHERE channel = 'sms'")).toEqual([{ status: "delivered" }]);
    expect(summary).toMatchObject({ delivered: 2, skipped: 1, failed: 1 });
    expect(await devices(admin.id)).toHaveLength(2); // a credential failure never deletes devices

    await emit(); // new events create no push rows while degraded
    expect(await pushRows()).toHaveLength(2);
  });

  it("probes with an empty VAPID-signed push and treats 404 as healthy, 401 as a credential failure", async () => {
    const admin = await moderator();
    await device(admin.id);
    await fx.q("INSERT INTO notification_channel_health (channel, status, consecutive_failures, next_probe_at) VALUES ('push', 'degraded', 1, now() - interval '1 second')");
    fake.script({ status: 401 });
    const log = (line: Record<string, unknown>) => logs.push(line);
    await runProbes(fx.db, [push], log);
    expect(await health()).toMatchObject({ status: "degraded" });

    await fx.q("UPDATE notification_channel_health SET next_probe_at = now() - interval '1 second'");
    await runProbes(fx.db, [push], log); // the fake answers an unknown made-up subscription 404
    expect(await health()).toMatchObject({ status: "operational", next_probe_at: null });
    const probe = fake.requests.at(-1)!;
    expect(probe.path).toBe("/fcm/send/made-up-token");
    expect(probe.payload).toBeNull();
    expect(probe.headers.authorization).toMatch(/^vapid t=.+, k=/);
  });

  it("honours Retry-After on 429 and treats 5xx as transient", async () => {
    const admin = await moderator();
    await device(admin.id);
    fake.script({ status: 429, headers: { "retry-after": "1800" } });
    await emit();
    await work();
    const [limited] = await pushRows();
    expect(limited).toMatchObject({ status: "queued", attempt_count: 1, last_failure_category: "rate_limited" });
    expect(new Date(limited.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);

    await fx.q("UPDATE notification_outbox SET next_attempt_at = now()");
    fake.script({ status: 503 });
    await work();
    expect((await pushRows())[0]).toMatchObject({ status: "queued", attempt_count: 2, last_failure_category: "provider_unavailable" });
    expect(await health()).toMatchObject({ status: "operational", consecutive_failures: 2 });
  });

  it("fails 400 permanently but keeps the subscription", async () => {
    const admin = await moderator();
    await device(admin.id);
    fake.script({ status: 400, times: 2 });
    await emit();
    await work();
    expect((await pushRows())[0]).toMatchObject({ status: "failed", last_failure_category: "push_rejected" });
    expect(await devices(admin.id)).toHaveLength(1);
    expect(fake.requests).toHaveLength(2); // the second attempt is the one without Topic
    expect(fake.requests[1]!.headers.topic).toBeUndefined();
  });

  it("resends without Topic when the push service rejects it", async () => {
    const admin = await moderator();
    await device(admin.id);
    fake.rejectTopic();
    await emit();
    await work();
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[0]!.headers.topic).toBe("review-awaiting_moderation");
    expect(fake.requests[1]!.headers.topic).toBeUndefined();
    expect(fake.requests[1]!.decrypted).toBe(true);
    expect((await pushRows())[0]).toMatchObject({ status: "delivered" });
  });

  it("never puts an endpoint, key or the private key in outbox rows, logs or audit", async () => {
    const admin = await moderator();
    const gone = await device(admin.id);
    const kept = await device(admin.id);
    fake.script({ status: 410 }, gone.endpoint);
    fake.script({ status: 500 }, kept.endpoint);
    await emit();
    await work();
    const everything = JSON.stringify([await fx.q("SELECT * FROM notification_outbox"), logs, await fx.q("SELECT * FROM admin_audit_events")]);
    for (const secret of [gone.endpoint, kept.endpoint, new URL(gone.endpoint).pathname, gone.p256dh, gone.auth, kept.auth, vapid.privateKey]) {
      expect(everything).not.toContain(secret);
    }
    expect(everything).toContain(kept.id); // the subscription id is the address
  });
});
