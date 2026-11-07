import { setResponseStatus } from "h3";
import { getAdminChannels } from "../../../../../notifications/admin-channels";
import { removePushDevice } from "../../../../../services/admin-push-subscriptions.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { requireAdmin } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  await removePushDevice({ db: useDb(), channels: getAdminChannels() }, auditContext(event, actor), { id: uuidParam(event) });
  setResponseStatus(event, 204);
  return null;
});
