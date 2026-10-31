import { createHash } from "node:crypto";
import type { Db, Executor, Tx } from "../database/types";
import type { ImportPreview, ImportTaxonomyKind } from "../../shared/schemas/admin-catalog-import";
import { countTaxonomy, identityKey, resolveTaxonomy, type ExistingTaxonomy } from "../../shared/utils/catalog-import/resolve-taxonomy";
import { ImportFileError, parseCatalogDocument, type ParsedEntry } from "../../shared/utils/catalog-import/parse";
import * as repository from "../repositories/admin-catalog-import.repository";
import { DomainError } from "../utils/domain-errors";
import type { ImportUpload } from "../utils/read-import-upload";

export interface CatalogImportDeps {
  db: Executor;
}

const TABLE: Record<ImportTaxonomyKind, repository.ImportTable> = { brand: "brands", "scent-note": "scent_notes", occasion: "occasions" };

/** Maps a whole-file refusal of the shared parser to the API's domain error. */
function toDomainError(error: ImportFileError): DomainError {
  if (error.code === "import_over_cap") return new DomainError(422, "Unprocessable Entity", error.code, { cap: error.detail.cap, limit: error.detail.limit, actual: error.detail.actual });
  return new DomainError(422, "Unprocessable Entity", error.code, error.detail.issues ? { issues: error.detail.issues } : {});
}

/**
 * The fingerprint of an upload: a SHA-256 over the `catalog` part and the digest of every image part (by filename),
 * so the commit can tell that the files changed after the preview. Order of the parts does not matter.
 */
export function fingerprintOf(upload: Pick<ImportUpload, "catalog" | "files">): string {
  const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  const files = upload.files.map((file) => `${digest(Buffer.from(file.name, "utf8"))}:${digest(file.data)}`).sort();
  return createHash("sha256").update(["catalog", digest(upload.catalog), ...files].join("\n")).digest("hex");
}

/**
 * Runs `work` while the admin holds their import lock (one import at a time per admin, held across processes by the
 * database). A second request gets `429 import_in_progress`; the lock is released when `work` ends or the connection drops.
 */
export async function withImportLock<T>(db: Db, userId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    if (!(await repository.tryLockImport(tx, userId))) throw new DomainError(429, "Too Many Requests", "import_in_progress");
    return work(tx);
  });
}

/** Finds, for a kind, the catalog's records by the English names the file writes. */
async function existingOf(db: Executor, kind: ImportTaxonomyKind, entries: ParsedEntry[]): Promise<Map<string, ExistingTaxonomy>> {
  const names = [...new Set(entries.flatMap((entry) => (entry.value ? [entry.value.nameEn] : [])))];
  const found = await repository.findByEnglishNames(db, TABLE[kind], names);
  return new Map(found.map((row) => [identityKey(row.input), { nameEn: row.nameEn, nameFa: row.nameFa }]));
}

/**
 * The import preview (spec "Preview"): reads the document, resolves every brand, scent note and occasion against the
 * catalog as it is now, and describes what a commit would do. It writes nothing.
 */
export async function previewCatalogImport({ db }: CatalogImportDeps, upload: ImportUpload): Promise<ImportPreview> {
  let parsed;
  try {
    parsed = parseCatalogDocument(upload.catalog);
  } catch (error) {
    if (error instanceof ImportFileError) throw toDomainError(error);
    throw error;
  }
  // Temporary: perfumes arrive with the perfume preview.
  if (parsed.perfumeCount > 0) throw new DomainError(422, "Unprocessable Entity", "import_perfumes_pending");

  const brands = resolveTaxonomy("brand", parsed.brands, await existingOf(db, "brand", parsed.brands));
  const scentNotes = resolveTaxonomy("scent-note", parsed.scentNotes, await existingOf(db, "scent-note", parsed.scentNotes));
  const occasions = resolveTaxonomy("occasion", parsed.occasions, await existingOf(db, "occasion", parsed.occasions));
  const counts = { brands: countTaxonomy(brands), scentNotes: countTaxonomy(scentNotes), occasions: countTaxonomy(occasions) };
  return {
    fingerprint: fingerprintOf(upload),
    counts: { perfumes: { published: 0, draft: 0, skipped: 0, leftOut: 0 }, ...counts },
    toCreate: {
      total: counts.brands.created + counts.scentNotes.created + counts.occasions.created,
      perfumes: 0,
      brands: counts.brands.created,
      scentNotes: counts.scentNotes.created,
      occasions: counts.occasions.created,
    },
    notices: [],
    brands,
    scentNotes,
    occasions,
  };
}
