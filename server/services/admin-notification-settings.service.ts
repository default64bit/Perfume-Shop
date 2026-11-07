import type { Db } from "../database/types";
import type { NotificationSettings, NotificationSettingsSaveBody } from "../../shared/schemas/admin-notification-settings";
import type { AdminChannelRegistry } from "../notifications/admin-channels";
import { channelAvailability } from "../notifications/channel-health";
import { healthOf, messageLocaleOf, preferencesOf, saveMessageLocale, savePreference } from "../repositories/admin-channels.repository";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

// An admin's own notification settings. Reads and writes touch only the actor's rows; the audit event names the
// choices that changed and never an address or chat id.

const SETTINGS_CHANNELS: readonly string[] = ["telegram"];

export interface NotificationSettingsDeps {
  db: Db;
  channels: AdminChannelRegistry;
}

export async function getNotificationSettings({ db, channels }: NotificationSettingsDeps, adminUserId: string): Promise<NotificationSettings> {
  const preferences = await preferencesOf(db, adminUserId);
  const result: NotificationSettings = { channels: [], locale: await messageLocaleOf(db, adminUserId) };
  for (const channel of channels) {
    // The push channel joins the settings page with its own slice (the schema and page know only Telegram until then).
    if (!SETTINGS_CHANNELS.includes(channel.key)) continue;
    const availability = await channelAvailability(db, channel);
    const connected = (await channel.addressesFor(db, adminUserId)).length > 0;
    result.channels.push({
      key: channel.key,
      availability,
      connected,
      enabled: preferences[channel.key] ?? true,
      since: availability === "degraded" ? ((await healthOf(db, channel.key))?.since.toISOString() ?? null) : null,
      connectUrl: connected ? null : (channel.connectUrl?.() ?? null),
    });
  }
  return result;
}

/** Saves the choices; a save that changes nothing writes and audits nothing. Returns the settings as they are now. */
export async function saveNotificationSettings(deps: NotificationSettingsDeps, context: AuditContext, body: NotificationSettingsSaveBody): Promise<NotificationSettings> {
  const before = await getNotificationSettings(deps, context.actorUserId);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const channel of before.channels) {
    const next = (body.channels as Record<string, boolean | undefined>)[channel.key];
    if (next !== undefined && next !== channel.enabled) changes[channel.key] = { from: channel.enabled, to: next };
  }
  if (body.locale !== before.locale) changes.locale = { from: before.locale, to: body.locale };
  if (Object.keys(changes).length > 0) {
    await auditedTransaction(deps.db, context, async (tx) => {
      for (const key of Object.keys(changes)) {
        if (key === "locale") await saveMessageLocale(tx, context.actorUserId, body.locale);
        else await savePreference(tx, context.actorUserId, key as never, changes[key]!.to as boolean);
      }
      return { result: undefined, audit: { action: "admin_notification_preference.update", entityType: "admin_notification_settings", entityId: context.actorUserId, changeSummary: changes } };
    });
  }
  return getNotificationSettings(deps, context.actorUserId);
}
