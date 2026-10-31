import { IMPORT_CATALOG_PART } from "~~/shared/constants/catalog-import";
import type { ImportPreview } from "~~/shared/schemas/admin-catalog-import";
import type { CatalogSelection } from "./catalog-import-files";

/** A failed import request, as the page words it: the status, the standard error body's data, or no answer at all. */
export class CatalogImportRequestError extends Error {
  constructor(
    readonly status: number | null,
    readonly data: { code?: string; cap?: string; limit?: number; actual?: number; issues?: { code: string; path: string }[] } = {},
    readonly network = false,
    readonly aborted = false,
  ) {
    super(data.code ?? (aborted ? "aborted" : network ? "network" : "request_failed"));
    this.name = "CatalogImportRequestError";
  }
}

export interface SendHooks {
  /** Bytes sent so far, with the total. */
  onProgress?: (sent: number, total: number) => void;
  /** Every byte has been sent; the server is now working. */
  onSent?: () => void;
  signal?: AbortSignal;
}

/** The multipart body of an import request: the document as `catalog`, each image as a `files` part named by its relative path. */
export function buildImportForm(selection: CatalogSelection, extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.append(IMPORT_CATALOG_PART, selection.catalog!.file, "catalog.json");
  for (const image of selection.images) form.append("files", image.file, image.path);
  for (const [name, value] of Object.entries(extra)) form.append(name, value);
  return form;
}

/**
 * Posts an import request with `XMLHttpRequest`, for the real upload progress `fetch` cannot give (as the image upload
 * does). The browser sets the multipart content type and boundary itself.
 */
export function sendCatalogImport(url: string, selection: CatalogSelection, hooks: SendHooks = {}, createXhr: () => XMLHttpRequest = () => new XMLHttpRequest()): Promise<ImportPreview> {
  return new Promise((resolve, reject) => {
    const xhr = createXhr();
    xhr.open("POST", url);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) hooks.onProgress?.(event.loaded, event.total);
    };
    xhr.upload.onload = () => hooks.onSent?.();
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // A non-JSON answer is an unknown failure below.
      }
      if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body as ImportPreview);
      else reject(new CatalogImportRequestError(xhr.status, (body as { data?: CatalogImportRequestError["data"] } | null)?.data ?? {}));
    };
    xhr.onerror = () => reject(new CatalogImportRequestError(null, {}, true));
    xhr.onabort = () => reject(new CatalogImportRequestError(null, {}, false, true));
    hooks.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(buildImportForm(selection));
  });
}
