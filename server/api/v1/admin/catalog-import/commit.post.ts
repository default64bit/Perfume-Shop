import { setResponseHeader } from "h3";
import { commitCatalogImport, withImportLock } from "../../../../services/admin-catalog-import.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { useObjectStorage } from "../../../../utils/object-storage";
import { readImportUpload } from "../../../../utils/read-import-upload";
import { requirePermission } from "../../../../utils/require-auth";

/**
 * The import commit (admin-catalog-import spec): the same multipart request as the preview plus a `fingerprint`
 * part. It re-reads the files, decides everything again and writes each record in its own transaction. Records are
 * written on separate connections; the admin's import lock is held meanwhile, so a second import is `429`.
 */
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "import-catalog");
  setResponseHeader(event, "cache-control", "private, no-store");
  const db = useDb();
  const context = auditContext(event, actor);
  return withImportLock(db, actor.userId, async () => commitCatalogImport({ db, storage: useObjectStorage }, context, await readImportUpload(event)));
});
