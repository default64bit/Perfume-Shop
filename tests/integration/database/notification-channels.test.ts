// @vitest-environment node
import { expect, it } from "vitest";
import { dbSuite, useCatalogFixtures } from "../support/catalog-fixtures";

// Migration 0014 (orders effort slice 2): the columns and tables the channel and inbox slices build on,
// checked against a database built from the committed migration chain.
dbSuite("notification-channels migration", () => {
  const fx = useCatalogFixtures();
  const columns = async (table: string) => new Map((await fx.q("SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = $1", [table])).map((row) => [row.column_name as string, row]));
  const violation = (promise: Promise<unknown>) => promise.then(() => null, (error: { constraint?: string }) => error.constraint ?? "other");

  it("adds a nullable token array to notifications limited to three values", async () => {
    expect((await columns("notifications")).get("tokens")).toMatchObject({ data_type: "ARRAY", is_nullable: "YES" });
    await fx.q("INSERT INTO permissions (key) VALUES ('moderate-reviews') ON CONFLICT DO NOTHING");
    const insert = (key: string, tokens: string[]) =>
      fx.q("INSERT INTO notifications (type, required_permission, source_entity_type, source_entity_id, tokens, dedupe_key) VALUES ('review.awaiting_moderation','moderate-reviews','review','r',$2,$1)", [key, tokens]);
    expect(await violation(insert("k-3", ["a", "b", "c"]))).toBeNull();
    expect(await violation(insert("k-4", ["a", "b", "c", "d"]))).toBe("notifications_token_limit");
    await fx.q("DELETE FROM notifications");
  });

  it("adds skipped_at and the admin recipient to the outbox, and the skipped status", async () => {
    const found = await columns("notification_outbox");
    expect(found.get("skipped_at")).toMatchObject({ data_type: "timestamp with time zone", is_nullable: "YES" });
    expect(found.get("recipient_user_id")).toMatchObject({ data_type: "uuid", is_nullable: "YES" });
    const labels = (await fx.q("SELECT unnest(enum_range(NULL::outbox_status))::text AS label")).map((row) => row.label);
    expect(labels).toContain("skipped");
  });

  it("stores a channel choice per admin and channel, and one message language per admin", async () => {
    const admin = await fx.user();
    await fx.q("INSERT INTO admin_notification_channel_preferences (admin_user_id, channel, enabled) VALUES ($1,'telegram',false)", [admin]);
    expect(await violation(fx.q("INSERT INTO admin_notification_channel_preferences (admin_user_id, channel, enabled) VALUES ($1,'telegram',true)", [admin]))).toBe(
      "admin_notification_channel_preferences_admin_user_id_channel_pk",
    );
    await fx.q("INSERT INTO admin_notification_settings (admin_user_id) VALUES ($1)", [admin]);
    expect((await fx.q("SELECT message_locale FROM admin_notification_settings WHERE admin_user_id = $1", [admin]))[0]!.message_locale).toBe("fa");
    // The fixture clears users between tests, and these rows restrict that.
    await fx.q("DELETE FROM admin_notification_channel_preferences");
    await fx.q("DELETE FROM admin_notification_settings");
  });

  it("keeps one health row per channel with a known status", async () => {
    await fx.q("INSERT INTO notification_channel_health (channel) VALUES ('telegram')");
    const row = (await fx.q("SELECT status, consecutive_failures FROM notification_channel_health WHERE channel = 'telegram'"))[0]!;
    expect(row).toEqual({ status: "operational", consecutive_failures: 0 });
    expect(await violation(fx.q("INSERT INTO notification_channel_health (channel, status) VALUES ('sms','broken')"))).toBe("notification_channel_health_status");
    await fx.q("DELETE FROM notification_channel_health");
  });
});
