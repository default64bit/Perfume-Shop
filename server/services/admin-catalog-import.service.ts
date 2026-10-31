import { createHash } from "node:crypto";
import type { Db, Executor, Tx } from "../database/types";
import type { ImportPerfumeEntry, ImportPreview, ImportTaxonomyKind } from "../../shared/schemas/admin-catalog-import";
import { countTaxonomy, identityKey, resolveTaxonomy, type ExistingTaxonomy } from "../../shared/utils/catalog-import/resolve-taxonomy";
import { countPerfumes, resolvePerfumes, slugOf } from "../../shared/utils/catalog-import/resolve-perfumes";
import { slugsInUse } from "../repositories/admin-product-document.repository";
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
  const brandRecords = resolveTaxonomy("brand", parsed.brands, await existingOf(db, "brand", parsed.brands));
  const scentNotes = resolveTaxonomy("scent-note", parsed.scentNotes, await existingOf(db, "scent-note", parsed.scentNotes));
  const occasions = resolveTaxonomy("occasion", parsed.occasions, await existingOf(db, "occasion", parsed.occasions));

  // Perfumes mention records by name: the ones the catalog already holds are found by the same identity.
  const mentions = (pick: (entry: ImportPerfumeEntry) => string[]) => parsed.perfumes.flatMap((perfume) => (perfume.value ? pick(perfume.value) : []));
  const mentioned = async (kind: ImportTaxonomyKind, names: string[]) => {
    const found = await repository.findByEnglishNames(db, TABLE[kind], [...new Set(names)]);
    return new Map(found.map((row) => [identityKey(row.input), row.nameEn]));
  };
  const slugs = parsed.perfumes.flatMap((perfume) => (perfume.value ? (slugOf(perfume.value)?.slug ?? []) : []));
  const resolution = resolvePerfumes({
    perfumes: parsed.perfumes,
    records: { brand: brandRecords, "scent-note": scentNotes, occasion: occasions },
    existing: {
      brand: await mentioned("brand", mentions((entry) => (entry.brand ? [entry.brand] : []))),
      "scent-note": await mentioned("scent-note", mentions((entry) => entry.notes ?? [])),
      occasion: await mentioned("occasion", mentions((entry) => entry.occasions ?? [])),
    },
    takenSlugs: new Set((await slugsInUse(db, [...new Set(slugs)])).keys()),
    sizes: await repository.listBottleSizes(db),
    files: new Set(upload.files.map((file) => file.name)),
    taxonomyFiles: new Set([...parsed.brands, ...parsed.scentNotes].flatMap((entry) => entry.value?.image?.file ?? [])),
  });
  // A brand mentioned only by name is a "to be created" brand beside the described ones.
  const brands = [...brandRecords, ...resolution.mentionedBrands];
  const counts = { brands: countTaxonomy(brands), scentNotes: countTaxonomy(scentNotes), occasions: countTaxonomy(occasions) };
  const perfumesToCreate = resolution.perfumes.filter((perfume) => perfume.outcome === "published" || perfume.outcome === "draft").length;
  return {
    fingerprint: fingerprintOf(upload),
    counts: { perfumes: countPerfumes(resolution.perfumes), ...counts },
    toCreate: {
      total: perfumesToCreate + counts.brands.created + counts.scentNotes.created + counts.occasions.created,
      perfumes: perfumesToCreate,
      brands: counts.brands.created,
      scentNotes: counts.scentNotes.created,
      occasions: counts.occasions.created,
    },
    notices: resolution.notices,
    perfumes: resolution.perfumes,
    brands,
    scentNotes,
    occasions,
  };
}
