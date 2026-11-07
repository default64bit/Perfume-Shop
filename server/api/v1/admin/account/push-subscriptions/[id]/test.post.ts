import { getAdminChannels } from "../../../../../../notifications/admin-channels";
import { sendPushTest } from "../../../../../../services/admin-push-subscriptions.service";
import { uuidParam } from "../../../../../../utils/admin-handlers";
import { requireAdmin } from "../../../../../../utils/require-auth";

// A test push to one of the caller's own devices: `{ result: "sent" | "rejected" | "unavailable" }`; 429 within 30 s.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  return sendPushTest({ db: useDb(), channels: getAdminChannels() }, actor.userId, uuidParam(event));
});
