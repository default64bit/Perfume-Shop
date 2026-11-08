import type { Tx } from "../database/types";
import { ADMIN_CHANNEL_KEYS } from "../../shared/constants/admin-channels";
import type { AttentionType } from "../../shared/constants/notification-catalog";
import { getAdminChannels } from "../notifications/admin-channels";
import { channelAvailability } from "../notifications/channel-health";
import { findRecipients, insertAdminOutbox } from "../repositories/admin-channels.repository";

export interface FanOutNotification {
  id: string;
  type: AttentionType;
  requiredPermission: string;
  sourceEntityType: string;
  sourceEntityId: string;
  tokens: string[];
}

/**
 * At event commit, queues one external message per admin, channel and address, in the event's own transaction: only when the
 * channel is operational, the admin holds the item's permission, their choice is on (a missing row is on) and they are
 * reachable. A channel that is not configured, switched off or degraded creates no rows. The row keeps the address
 * snapshot and the admin's message language; the worker re-checks all of it at send time.
 */
export async function fanOutAdminChannels(tx: Tx, notification: FanOutNotification): Promise<number> {
  let queued = 0;
  for (const channel of getAdminChannels()) {
    if (!(ADMIN_CHANNEL_KEYS as readonly string[]).includes(channel.key)) continue;
    if ((await channelAvailability(tx, channel)) !== "operational") continue;
    for (const recipient of await findRecipients(tx, { permission: notification.requiredPermission, channel: channel.key })) {
      if (!recipient.enabled) continue;
      for (const address of await channel.addressesFor(tx, recipient.userId)) {
        const id = await insertAdminOutbox(tx, {
          dedupeKey: `${channel.key}:${notification.id}:${address}`,
          channel: channel.key,
          eventKey: notification.type,
          locale: recipient.locale,
          recipient: address,
          tokens: notification.tokens,
          sourceEntityType: notification.sourceEntityType,
          sourceEntityId: notification.sourceEntityId,
          notificationId: notification.id,
          recipientUserId: recipient.userId,
        });
        if (id) queued += 1;
      }
    }
  }
  return queued;
}
