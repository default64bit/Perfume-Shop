// @vitest-environment node
import webpush from "web-push";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PUSH_TEST_COPY } from "../../shared/constants/admin-channels";
import { notificationSettingsSaveSchema } from "../../shared/schemas/admin-notification-settings";
import { pushSubscribeSchema } from "../../shared/schemas/admin-push-subscriptions";
import { createPushChannel } from "../../server/notifications/push/channel";
import { resolvePushConfig } from "../../server/notifications/push/config";
import type { AdminNotificationChannel } from "../../server/notifications/admin-channels";
import { demoteAccount, disableAccount } from "../../server/services/account-access.service";
import { getNotificationSettings, saveNotificationSettings } from "../../server/services/admin-notification-settings.service";
import { listPushDevices, removePushDevice, resetPushTestPace, sendPushTest, subscribePush } from "../../server/services/admin-push-subscriptions.service";
import { purgeStalePushSubscriptions } from "../../server/services/push-subscription-retention.service";
import { createAccessFactory } from "../fixtures/access-factory";
import { startFakePush, type FakePush } from "../fixtures/fake-push";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The admin's own push devices (admin-notifications spec "API contract"; notifications spec "Browser push channel for
// admins"), through the services the route handlers call, on real PostgreSQL and the local fake push service.
dbSuite("admin push subscriptions", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  const vapid = webpush.generateVAPIDKeys();
  let fake: FakePush;
  let push: AdminNotificationChannel;
  let clock = new Date("2026-11-01T10:00:00Z");
  const deps = () => ({ db: fx.db, channels: [push], now: () => clock });
  const contextOf = (adminId: string) => ({ actorUserId: adminId });
  const audits = () => fx.q("SELECT actor_user_id, action, entity_id, change_summary FROM admin_audit_events ORDER BY created_at, id");
  const devices = (adminId: string) => fx.q("SELECT * FROM admin_push_subscriptions WHERE admin_user_id = $1 ORDER BY created_at, id", [adminId]);
  const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

  async function subscribe(adminId: string, localeScope: "fa" | "en" = "fa", userAgent: string | null = UA) {
    const subscription = fake.subscribe();
    const device = await subscribePush(deps(), contextOf(adminId), { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth }, localeScope, userAgent });
    return { ...subscription, device };
  }

  beforeAll(async () => {
    fake = await startFakePush();
  });
  afterAll(async () => {
    await fake.close();
  });
  beforeEach(() => {
    fake.clear();
    resetPushTestPace();
    clock = new Date("2026-11-01T10:00:00Z");
    push = createPushChannel(resolvePushConfig({ NUXT_VAPID_PUBLIC_KEY: vapid.publicKey, NUXT_VAPID_PRIVATE_KEY: vapid.privateKey, NUXT_VAPID_SUBJECT: "mailto:ops@shop.example.ir" }));
  });
  afterEach(async () => {
    for (const table of ["notification_outbox", "notifications", "notification_channel_health", "admin_notification_channel_preferences", "admin_notification_settings", "admin_push_subscriptions", "admin_telegram_bindings", "auth_sessions", "user_roles"]) {
      await fx.q(`DELETE FROM ${table}`);
    }
    await fx.q("ALTER TABLE roles DISABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions DISABLE TRIGGER role_permissions_protect_super");
    await fx.q("DELETE FROM roles");
    await fx.q("ALTER TABLE roles ENABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions ENABLE TRIGGER role_permissions_protect_super");
    // The audit table refuses deletes; the fixtures' own teardown does the same dance.
    await fx.q("ALTER TABLE admin_audit_events DISABLE TRIGGER ALL");
    await fx.q("DELETE FROM admin_audit_events");
    await fx.q("ALTER TABLE admin_audit_events ENABLE TRIGGER ALL");
  });

  describe("subscribe", () => {
    it("stores the label and locale scope, never the user agent, and returns the device without endpoint or keys", async () => {
      const admin = await access.admin({ permissions: [] });
      const { device, endpoint } = await subscribe(admin.id, "en");
      expect(device).toEqual({ id: expect.any(String), deviceLabel: "Chrome on Linux", localeScope: "en", createdAt: expect.any(String), lastSuccessAt: null });
      expect(JSON.stringify(device)).not.toContain(endpoint);
      const [row] = await devices(admin.id);
      expect(row).toMatchObject({ device_label: "Chrome on Linux", locale_scope: "en" });
      expect(JSON.stringify(row)).not.toContain("Mozilla");
    });

    it("audits admin_push_subscription.create with the label and locale, and never the endpoint or keys", async () => {
      const admin = await access.admin({ permissions: [] });
      const { device, endpoint, p256dh, auth } = await subscribe(admin.id);
      const events = await audits();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ actor_user_id: admin.id, action: "admin_push_subscription.create", entity_id: device.id, change_summary: { deviceLabel: "Chrome on Linux", localeScope: "fa" } });
      const text = JSON.stringify(events);
      for (const secret of [endpoint, p256dh, auth, new URL(endpoint).pathname]) expect(text).not.toContain(secret);
    });

    it("moves an endpoint owned by another admin to the caller, keeping one row", async () => {
      const first = await access.admin({ permissions: [] });
      const second = await access.admin({ permissions: [] });
      const { endpoint, p256dh, auth } = await subscribe(first.id);
      const moved = await subscribePush(deps(), contextOf(second.id), { endpoint, keys: { p256dh, auth }, localeScope: "en", userAgent: UA });
      expect(await devices(first.id)).toHaveLength(0);
      expect(await devices(second.id)).toHaveLength(1);
      expect(moved.localeScope).toBe("en");
      expect((await audits()).at(-1)!.change_summary).toMatchObject({ movedFromAdminId: first.id });
    });

    it("re-subscribing the same endpoint through the other locale's worker keeps a single device", async () => {
      const admin = await access.admin({ permissions: [] });
      const { endpoint, p256dh, auth, device } = await subscribe(admin.id, "fa");
      const again = await subscribePush(deps(), contextOf(admin.id), { endpoint, keys: { p256dh, auth }, localeScope: "en", userAgent: UA });
      expect(again.id).toBe(device.id);
      expect(await devices(admin.id)).toHaveLength(1);
    });

    it("validates the body: https endpoint, key shapes, locale and no extra fields", () => {
      const valid = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) }, localeScope: "fa" };
      expect(pushSubscribeSchema.safeParse(valid).success).toBe(true);
      for (const bad of [
        { ...valid, endpoint: "http://push.example/abc" },
        { ...valid, endpoint: "not a url" },
        { ...valid, keys: { p256dh: "short", auth: valid.keys.auth } },
        { ...valid, keys: { p256dh: valid.keys.p256dh, auth: "has space and ??" } },
        { ...valid, localeScope: "de" },
        { ...valid, adminUserId: "x" },
      ]) {
        expect(pushSubscribeSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
      }
    });
  });

  describe("list and remove", () => {
    it("lists only the caller's own devices, oldest first", async () => {
      const mine = await access.admin({ permissions: [] });
      const theirs = await access.admin({ permissions: [] });
      const a = await subscribe(mine.id);
      await subscribe(theirs.id);
      const b = await subscribe(mine.id, "en", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0");
      const listed = await listPushDevices(deps(), mine.id);
      expect(listed.map((device) => device.id)).toEqual([a.device.id, b.device.id]);
      expect(listed[1]!.deviceLabel).toBe("Firefox on Windows");
      expect(JSON.stringify(listed)).not.toContain("http");
    });

    it("removes by id and by endpoint, each audited as admin_push_subscription.delete without the endpoint", async () => {
      const admin = await access.admin({ permissions: [] });
      const a = await subscribe(admin.id);
      const b = await subscribe(admin.id);
      await removePushDevice(deps(), contextOf(admin.id), { id: a.device.id });
      await removePushDevice(deps(), contextOf(admin.id), { endpoint: b.endpoint });
      expect(await devices(admin.id)).toHaveLength(0);
      const deletes = (await audits()).filter((event) => event.action === "admin_push_subscription.delete");
      expect(deletes.map((event) => event.entity_id)).toEqual([a.device.id, b.device.id]);
      expect(deletes[0]!.change_summary).toMatchObject({ deviceLabel: "Chrome on Linux", localeScope: "fa" });
      expect(JSON.stringify(deletes)).not.toContain(b.endpoint);
    });

    it("answers 404 for another admin's id or endpoint, and for one that is gone, leaving the device alone", async () => {
      const owner = await access.admin({ permissions: [] });
      const other = await access.admin({ permissions: [] });
      const device = await subscribe(owner.id);
      for (const target of [{ id: device.device.id }, { endpoint: device.endpoint }, { id: crypto.randomUUID() }]) {
        await expect(removePushDevice(deps(), contextOf(other.id), target)).rejects.toMatchObject({ statusCode: 404 });
      }
      expect(await devices(owner.id)).toHaveLength(1);
      expect((await audits()).filter((event) => event.action === "admin_push_subscription.delete")).toHaveLength(0);
    });
  });

  describe("test push", () => {
    it("pushes the fixed text to that device only, in the admin's message language, with no inbox item, outbox row or audit", async () => {
      const admin = await access.admin({ permissions: [] });
      await fx.q("INSERT INTO admin_notification_settings (admin_user_id, message_locale) VALUES ($1, 'en')", [admin.id]);
      const target = await subscribe(admin.id);
      await subscribe(admin.id); // a second device that must not be pushed
      const before = (await audits()).length;

      expect(await sendPushTest(deps(), admin.id, target.device.id)).toEqual({ result: "sent" });
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0]!.path).toBe(new URL(target.endpoint).pathname);
      expect(fake.requests[0]!.payload).toMatchObject({ title: PUSH_TEST_COPY.en.title, body: "Test notification from Peyda Admin", link: null, notificationId: null, locale: "en", dir: "ltr" });
      expect(await fx.q("SELECT 1 FROM notifications")).toHaveLength(0);
      expect(await fx.q("SELECT 1 FROM notification_outbox")).toHaveLength(0);
      expect(await audits()).toHaveLength(before);
    });

    it("uses the Persian copy right to left for a Persian-language admin", async () => {
      const admin = await access.admin({ permissions: [] });
      const target = await subscribe(admin.id);
      await sendPushTest(deps(), admin.id, target.device.id);
      expect(fake.requests[0]!.payload).toMatchObject({ locale: "fa", dir: "rtl", body: PUSH_TEST_COPY.fa.body });
    });

    it("answers 404 for another admin's device without sending", async () => {
      const owner = await access.admin({ permissions: [] });
      const other = await access.admin({ permissions: [] });
      const target = await subscribe(owner.id);
      await expect(sendPushTest(deps(), other.id, target.device.id)).rejects.toMatchObject({ statusCode: 404 });
      expect(fake.requests).toHaveLength(0);
    });

    it("answers 429 within 30 seconds per admin and allows the next one after", async () => {
      const admin = await access.admin({ permissions: [] });
      const other = await access.admin({ permissions: [] });
      const target = await subscribe(admin.id);
      const otherTarget = await subscribe(other.id);
      await sendPushTest(deps(), admin.id, target.device.id);
      clock = new Date(clock.getTime() + 29_000);
      await expect(sendPushTest(deps(), admin.id, target.device.id)).rejects.toMatchObject({ statusCode: 429, data: { retryAfter: 1 } });
      expect(await sendPushTest(deps(), other.id, otherTarget.device.id)).toEqual({ result: "sent" });
      clock = new Date(clock.getTime() + 1_000);
      expect(await sendPushTest(deps(), admin.id, target.device.id)).toEqual({ result: "sent" });
      expect(fake.requests).toHaveLength(3);
    });

    it("reports rejected when the push service no longer knows the device, and unavailable for a server error", async () => {
      const admin = await access.admin({ permissions: [] });
      const target = await subscribe(admin.id);
      fake.script({ status: 410 }, target.endpoint);
      expect(await sendPushTest(deps(), admin.id, target.device.id)).toEqual({ result: "rejected" });
      resetPushTestPace();
      fake.script({ status: 503 }, target.endpoint);
      expect(await sendPushTest(deps(), admin.id, target.device.id)).toEqual({ result: "unavailable" });
      expect(await devices(admin.id)).toHaveLength(1);
      expect((await audits()).filter((event) => event.action !== "admin_push_subscription.create")).toHaveLength(0);
    });

    it("reports unavailable without contacting the push service when the channel is not configured", async () => {
      const admin = await access.admin({ permissions: [] });
      const target = await subscribe(admin.id);
      const off = createPushChannel(resolvePushConfig({}));
      expect(await sendPushTest({ ...deps(), channels: [off] }, admin.id, target.device.id)).toEqual({ result: "unavailable" });
      expect(fake.requests).toHaveLength(0);
    });
  });

  describe("notification settings", () => {
    it("lists the push channel and the VAPID public key when configured, and omits the key otherwise", async () => {
      const admin = await access.admin({ permissions: [] });
      await subscribe(admin.id);
      const configured = await getNotificationSettings({ ...deps(), pushPublicKey: vapid.publicKey }, admin.id);
      expect(configured.vapidPublicKey).toBe(vapid.publicKey);
      expect(configured.channels).toEqual([expect.objectContaining({ key: "push", availability: "operational", connected: true, enabled: true })]);
      expect(JSON.stringify(configured)).not.toContain(fake.url);
      const bare = await getNotificationSettings({ ...deps(), channels: [createPushChannel(resolvePushConfig({}))], pushPublicKey: null }, admin.id);
      expect(bare).not.toHaveProperty("vapidPublicKey");
      expect(bare.channels[0]).toMatchObject({ key: "push", availability: "not_configured", connected: true });
    });

    it("accepts channels.push in the save schema and audits the change as today", async () => {
      const admin = await access.admin({ permissions: [] });
      const body = notificationSettingsSaveSchema.parse({ channels: { push: false }, locale: "fa" });
      const saved = await saveNotificationSettings(deps(), contextOf(admin.id), body);
      expect(saved.channels[0]).toMatchObject({ key: "push", enabled: false });
      expect(await audits()).toEqual([expect.objectContaining({ action: "admin_notification_preference.update", change_summary: { push: { from: true, to: false } } })]);
      expect(notificationSettingsSaveSchema.safeParse({ channels: { sms: true }, locale: "fa" }).success).toBe(false);
    });
  });

  describe("lifecycle", () => {
    const actorOf = (admin: { id: string }) => ({ userId: admin.id, isSuper: true });

    it("deletes all of an admin's devices, and only theirs, when the account is disabled", async () => {
      const owner = await access.superAdmin();
      const target = await access.admin({ permissions: [] });
      const bystander = await access.admin({ permissions: [] });
      const a = await subscribe(target.id);
      await subscribe(target.id);
      await subscribe(bystander.id);
      await disableAccount(target.id, { db: fx.db, now: () => clock }, { actor: actorOf(owner), context: contextOf(owner.id), reason: "Left the company" });
      expect(await devices(target.id)).toHaveLength(0);
      expect(await devices(bystander.id)).toHaveLength(1);
      const deletes = (await audits()).filter((event) => event.action === "admin_push_subscription.delete");
      expect(deletes).toHaveLength(2);
      expect(deletes.map((event) => event.entity_id)).toContain(a.device.id);
      expect(deletes[0]).toMatchObject({ actor_user_id: owner.id, change_summary: { adminId: target.id, reason: "account_disabled" } });
      expect(JSON.stringify(deletes)).not.toContain(a.endpoint);
    });

    it("deletes them on demotion in the same transaction as the Telegram invalidation", async () => {
      const owner = await access.superAdmin();
      const target = await access.admin({ permissions: [] });
      await subscribe(target.id);
      await fx.q("INSERT INTO admin_telegram_bindings (admin_user_id, telegram_user_id, chat_id, phone_e164) VALUES ($1, 1001, 2002, '+989120000000')", [target.id]);
      await demoteAccount(target.id, { db: fx.db, now: () => clock }, { actor: actorOf(owner), context: contextOf(owner.id), reason: "Role change" });
      expect(await devices(target.id)).toHaveLength(0);
      expect((await fx.q("SELECT status FROM admin_telegram_bindings"))[0]).toMatchObject({ status: "invalidated" });
      expect((await audits()).filter((event) => event.action === "admin_push_subscription.delete")[0]!.change_summary).toMatchObject({ reason: "admin_demoted" });
    });

    it("rolls the deletion back when the account action fails", async () => {
      const owner = await access.superAdmin();
      const target = await access.admin({ permissions: [] });
      await subscribe(target.id);
      // A non-super actor may not act on a super account: the transaction aborts after the lock, before any change.
      const superTarget = await access.superAdmin();
      await subscribe(superTarget.id);
      await expect(disableAccount(superTarget.id, { db: fx.db, now: () => clock }, { actor: { userId: owner.id, isSuper: false }, context: contextOf(owner.id), reason: "x" })).rejects.toBeTruthy();
      expect(await devices(superTarget.id)).toHaveLength(1);
    });

    it("purges devices with no success for 90 days, counting from creation when never sent, and audits the count only", async () => {
      const admin = await access.admin({ permissions: [] });
      const never = await subscribe(admin.id);
      const stale = await subscribe(admin.id);
      const fresh = await subscribe(admin.id);
      const recentlyCreatedOldSuccess = await subscribe(admin.id);
      const day = 86_400_000;
      const ago = (days: number) => new Date(clock.getTime() - days * day);
      await fx.q("UPDATE admin_push_subscriptions SET created_at = $2 WHERE id = $1", [never.device.id, ago(91)]);
      await fx.q("UPDATE admin_push_subscriptions SET created_at = $2, last_success_at = $3 WHERE id = $1", [stale.device.id, ago(200), ago(91)]);
      await fx.q("UPDATE admin_push_subscriptions SET created_at = $2, last_success_at = $3 WHERE id = $1", [fresh.device.id, ago(200), ago(89)]);
      await fx.q("UPDATE admin_push_subscriptions SET created_at = $2 WHERE id = $1", [recentlyCreatedOldSuccess.device.id, ago(89)]);

      expect(await purgeStalePushSubscriptions({ db: fx.db, now: () => clock })).toBe(2);
      expect((await devices(admin.id)).map((row) => row.id).sort()).toEqual([fresh.device.id, recentlyCreatedOldSuccess.device.id].sort());
      const purges = (await audits()).filter((event) => event.actor_user_id === null);
      expect(purges).toHaveLength(1);
      expect(purges[0]).toMatchObject({ action: "admin_push_subscription.delete", change_summary: { purged: 2, reason: "inactive_90_days" } });

      expect(await purgeStalePushSubscriptions({ db: fx.db, now: () => clock })).toBe(0);
      expect((await audits()).filter((event) => event.actor_user_id === null)).toHaveLength(1);
    });
  });
});

describe("push subscription device labels", () => {
  it("is derived from the user agent", async () => {
    const { deviceLabelFromUserAgent } = await import("../../server/utils/device-label");
    expect(deviceLabelFromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0")).toBe("Edge on Windows");
    expect(deviceLabelFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iOS");
    expect(deviceLabelFromUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(deviceLabelFromUserAgent(undefined)).toBe("Browser");
  });
});
