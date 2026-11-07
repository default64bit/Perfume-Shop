import { getRequestHeader, setResponseStatus } from "h3";
import { pushSubscribeSchema } from "../../../../../../shared/schemas/admin-push-subscriptions";
import { getAdminChannels } from "../../../../../notifications/admin-channels";
import { subscribePush } from "../../../../../services/admin-push-subscriptions.service";
import { auditContext } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requireAdmin } from "../../../../../utils/require-auth";

// Subscribes this browser. The user agent only yields the device label; it is not stored.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  const body = await parseBody(event, pushSubscribeSchema);
  const device = await subscribePush({ db: useDb(), channels: getAdminChannels() }, auditContext(event, actor), { ...body, userAgent: getRequestHeader(event, "user-agent") });
  setResponseStatus(event, 201);
  return device;
});
