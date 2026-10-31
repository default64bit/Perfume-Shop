import { useMutation } from "@tanstack/vue-query";
import type { ImportPreview, ImportResults } from "~~/shared/schemas/admin-catalog-import";
import type { CatalogSelection } from "~/utils/catalog-import-files";
import { sendCatalogImport, type SendHooks } from "~/utils/catalog-import-upload";

const PREVIEW_URL = "/api/v1/admin/catalog-import/preview";

/** The import preview as a mutation (it asks the server a question and saves nothing); the transport is XHR for upload progress. */
export function useCatalogImportPreview() {
  return useMutation({
    mutationFn: ({ selection, hooks }: { selection: CatalogSelection; hooks?: SendHooks }): Promise<ImportPreview> => sendCatalogImport<ImportPreview>(PREVIEW_URL, selection, hooks),
    retry: false,
  });
}

const COMMIT_URL = "/api/v1/admin/catalog-import/commit";

/** The import commit as a mutation: the same files again plus the preview's fingerprint; the server decides everything anew. */
export function useCatalogImportCommit() {
  return useMutation({
    mutationFn: ({ selection, fingerprint, hooks }: { selection: CatalogSelection; fingerprint: string; hooks?: SendHooks }): Promise<ImportResults> =>
      sendCatalogImport<ImportResults>(COMMIT_URL, selection, hooks, undefined, { fingerprint }),
    retry: false,
  });
}
