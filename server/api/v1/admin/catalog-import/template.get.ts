import { setResponseHeaders } from "h3";
import { catalogImportTemplate } from "../../../../services/admin-catalog-import.service";
import { requirePermission } from "../../../../utils/require-auth";

/**
 * The downloadable example catalog (admin-catalog-import spec "Template"). It needs `import-catalog`, reads only which
 * bottle sizes are enabled, writes no audit event and is not in the mutating-route registry.
 */
export default defineEventHandler(async (event) => {
  await requirePermission(event, "import-catalog");
  setResponseHeaders(event, {
    "content-type": "application/json; charset=utf-8",
    "content-disposition": 'attachment; filename="catalog-import-template.json"',
    "cache-control": "private, no-store",
  });
  return JSON.stringify(await catalogImportTemplate({ db: useDb() }), null, 2);
});
