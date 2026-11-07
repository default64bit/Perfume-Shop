import { setResponseStatus } from "h3";
import { pushUnsubscribeSchema } from "../../../../../../shared/schemas/admin-push-subscriptions";
import { getAdminChannels } from "../../../../../notifications/admin-channels";
import { removePushDevice } from "../../../../../services/admin-push-subscriptions.service";
import { auditContext } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requireAdmin } from "../../../../../utils/require-auth";

// Removes this browser's own subscription by endpoint (in the body, so the capability URL is never in a URL).
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  const body = await parseBody(event, pushUnsubscribeSchema);
  await removePushDevice({ db: useDb(), channels: getAdminChannels() }, auditContext(event, actor), { endpoint: body.endpoint });
  setResponseStatus(event, 204);
  return null;
});
