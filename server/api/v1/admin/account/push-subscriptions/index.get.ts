import { getAdminChannels } from "../../../../../notifications/admin-channels";
import { listPushDevices } from "../../../../../services/admin-push-subscriptions.service";
import { requireAdmin } from "../../../../../utils/require-auth";

// The admin's own browser push devices (label, language, dates); never the endpoint or keys. Any admin, own rows only.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  return listPushDevices({ db: useDb(), channels: getAdminChannels() }, actor.userId);
});
