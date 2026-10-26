import { z } from "zod";
import { PREREQUISITE_RECORDS, PREREQUISITES } from "../../../../shared/constants/admin-prerequisites";
import { getPrerequisiteStatus } from "../../../services/admin-prerequisites.service";
import { parseQuery } from "../../../utils/parse-query";
import { requirePermission } from "../../../utils/require-auth";

// Setup-checklist status of a record type. It needs the record's own page permission, so an admin
// never needs `manage-brands` merely to see the checklist; it returns booleans only.
export default defineEventHandler(async (event) => {
  const { record } = parseQuery(event, z.object({ record: z.enum(PREREQUISITE_RECORDS) }));
  await requirePermission(event, PREREQUISITES[record].permission);
  return getPrerequisiteStatus({ db: useDb() }, record);
});
