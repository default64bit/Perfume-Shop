import { setResponseHeader } from "h3";
import { previewCatalogImport, withImportLock } from "../../../../services/admin-catalog-import.service";
import { readImportUpload } from "../../../../utils/read-import-upload";
import { requirePermission } from "../../../../utils/require-auth";

/**
 * The import preview (admin-catalog-import spec): one `multipart/form-data` request, the document plus the image
 * files, answered with what a commit would do. It writes nothing. The CSRF guard allowlists exactly this route and
 * keeps its Origin check; one import runs at a time per admin, held by the database.
 */
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "import-catalog");
  setResponseHeader(event, "cache-control", "private, no-store");
  const db = useDb();
  return withImportLock(db, actor.userId, async (tx) => previewCatalogImport({ db: tx }, await readImportUpload(event)));
});
