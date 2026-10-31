import { useMutation } from "@tanstack/vue-query";
import type { ImportPreview } from "~~/shared/schemas/admin-catalog-import";
import type { CatalogSelection } from "~/utils/catalog-import-files";
import { sendCatalogImport, type SendHooks } from "~/utils/catalog-import-upload";

const PREVIEW_URL = "/api/v1/admin/catalog-import/preview";

/** The import preview as a mutation (it asks the server a question and saves nothing); the transport is XHR for upload progress. */
export function useCatalogImportPreview() {
  return useMutation({
    mutationFn: ({ selection, hooks }: { selection: CatalogSelection; hooks?: SendHooks }): Promise<ImportPreview> => sendCatalogImport(PREVIEW_URL, selection, hooks),
    retry: false,
  });
}
