import { getAdminChannels } from "../../../../notifications/admin-channels";
import { pushPublicKeyOf } from "../../../../notifications/push/config";
import { getNotificationSettings } from "../../../../services/admin-notification-settings.service";
import { requireAdmin } from "../../../../utils/require-auth";

// The admin's own external-channel choices and message language: any admin, no permission key, own state only.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  return getNotificationSettings({ db: useDb(), channels: getAdminChannels(), pushPublicKey: pushPublicKeyOf() }, actor.userId);
});
