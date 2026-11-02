import { notificationSettingsSaveSchema } from "../../../../../shared/schemas/admin-notification-settings";
import { getAdminChannels } from "../../../../notifications/admin-channels";
import { saveNotificationSettings } from "../../../../services/admin-notification-settings.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requireAdmin } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  const body = await parseBody(event, notificationSettingsSaveSchema);
  return saveNotificationSettings({ db: useDb(), channels: getAdminChannels() }, auditContext(event, actor), body);
});
