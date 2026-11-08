import { z } from "zod";
import { LOCALES, type Locale } from "../constants/database-enums";
import type { AdminChannelKey, ChannelAvailability } from "../constants/admin-channels";

// An admin's own notification settings (admin-notifications spec "Notification settings page"): one choice per
// registered external channel and one message language. Own state only; the inbox itself cannot be turned off.

/** Strict: a reserved or unknown channel key (`sms`, `email`) is a validation error, not silently ignored. */
export const notificationSettingsSaveSchema = z
  .object({
    channels: z.object({ telegram: z.boolean().optional(), push: z.boolean().optional() }).strict(),
    locale: z.enum(LOCALES),
  })
  .strict();
export type NotificationSettingsSaveBody = z.output<typeof notificationSettingsSaveSchema>;

export interface ChannelSettings {
  key: AdminChannelKey;
  availability: ChannelAvailability;
  /** The admin can be reached on it (for Telegram, an active binding). */
  connected: boolean;
  /** The admin's own choice; on unless they turned it off. */
  enabled: boolean;
  /** When a degraded channel went down. */
  since: string | null;
  /** Where to connect, when the channel has such a place and the admin is not connected. */
  connectUrl: string | null;
}

export interface NotificationSettings {
  channels: ChannelSettings[];
  locale: Locale;
  /** The VAPID public key a browser subscribes with; present only when push is configured. */
  vapidPublicKey?: string;
}

