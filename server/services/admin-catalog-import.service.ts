import { createHash } from "node:crypto";
import type { Db, Executor, Tx } from "../database/types";
import type { ObjectStorage } from "../utils/object-storage";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import { createBrandIn } from "./admin-brands.service";
import { discardStagingCopy, stageImage, type Promotion } from "./admin-media.service";
import { occasionService, scentNoteService } from "./admin-taxonomy.service";
import { writeLog } from "../utils/logger";
import { IMPORT_CAPS } from "../../shared/constants/catalog-import";
import type { ImportPerfumeEntry, ImportPreview, ImportReason, ImportResultCounts, ImportResultEntry, ImportResults, ImportTaxonomyKind, ImportTaxonomyRecord } from "../../shared/schemas/admin-catalog-import";
import { countTaxonomy, identityKey, resolveTaxonomy, type ExistingTaxonomy } from "../../shared/utils/catalog-import/resolve-taxonomy";
import { buildCatalogTemplate } from "../../shared/utils/catalog-import/template";
import { applyImageDefects, countPerfumes, isValidImportPath, resolvePerfumes, slugOf } from "../../shared/utils/catalog-import/resolve-perfumes";
import { slugsInUse } from "../repositories/admin-product-document.repository";
import { ImportFileError, parseCatalogDocument, type ParsedEntry } from "../../shared/utils/catalog-import/parse";
import * as repository from "../repositories/admin-catalog-import.repository";
import { importDecodeGate } from "../utils/decode-gate";
import { DomainError } from "../utils/domain-errors";
import { processImage } from "../utils/image-processing";
import type { ImportReasonCode } from "../../shared/constants/catalog-import";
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

const DEFECT_OF: Record<string, ImportReasonCode> = { too_large: "image_too_large", unsupported_type: "image_unsupported_type", not_decodable: "image_not_decodable", too_many_pixels: "image_too_many_pixels" };

/**
 * Runs the hand-upload pipeline on each distinct file (decoded once however many records name it, at most four at a
 * time server-wide) and throws the result away. Returns the files that failed, with the reason each earned.
 */
export async function decodeImages(files: ReadonlyMap<string, Buffer>): Promise<Map<string, ImportReasonCode>> {
  const defects = new Map<string, ImportReasonCode>();
  await Promise.all(
    [...files].map(([name, data]) =>
      importDecodeGate.run(async () => {
        try {
          await processImage(data);
        } catch (error) {
          const e = error as DomainError;
          defects.set(name, e.data?.animated ? "image_animated" : (DEFECT_OF[e.data?.code] ?? "image_not_decodable"));
        }
      }),
    ),
  );
  return defects;
}

/** Finds, for a kind, the catalog's records by the English names the file writes. */
async function existingOf(db: Executor, kind: ImportTaxonomyKind, entries: ParsedEntry[]): Promise<Map<string, ExistingTaxonomy>> {
  const names = [...new Set(entries.flatMap((entry) => (entry.value ? [entry.value.nameEn] : [])))];
  const found = await repository.findByEnglishNames(db, TABLE[kind], names);
  return new Map(found.map((row) => [identityKey(row.input), { nameEn: row.nameEn, nameFa: row.nameFa }]));
}

/**
 * Reads the document and decides every record against the catalog as it is now: the one decision both the preview
 * (which describes it) and the commit (which acts on it, after deciding again) are built on. It writes nothing.
 */
async function resolveCatalog(db: Executor, upload: ImportUpload) {
  let parsed;
  try {
    parsed = parseCatalogDocument(upload.catalog);
  } catch (error) {
    if (error instanceof ImportFileError) throw toDomainError(error);
    throw error;
  }
  const partNames = new Set(upload.files.map((file) => file.name));
  const resolvedBrands = resolveTaxonomy("brand", parsed.brands, await existingOf(db, "brand", parsed.brands));
  const resolvedNotes = resolveTaxonomy("scent-note", parsed.scentNotes, await existingOf(db, "scent-note", parsed.scentNotes));

  // Every referenced file that was sent goes through the image pipeline once; the result is discarded.
  const referenced = new Set<string>([
    ...[...resolvedBrands, ...resolvedNotes].flatMap((record) => (record.outcome === "create" && record.image ? [record.image.file] : [])),
    ...parsed.perfumes.flatMap((perfume) => perfume.value?.images?.map((image) => image.file) ?? []),
  ]);
  const toDecode = new Map<string, Buffer>();
  for (const part of upload.files) if (referenced.has(part.name) && isValidImportPath(part.name) && !toDecode.has(part.name)) toDecode.set(part.name, part.data);
  const defects = await decodeImages(toDecode);
  const brandRecords = applyImageDefects(resolvedBrands, partNames, defects);
  const scentNotes = applyImageDefects(resolvedNotes, partNames, defects);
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
    files: partNames,
    imageDefects: defects,
    taxonomyFiles: new Set([...parsed.brands, ...parsed.scentNotes].flatMap((entry) => entry.value?.image?.file ?? [])),
  });
  return { parsed, brandRecords, scentNotes, occasions, resolution };
}

/**
 * The import preview (spec "Preview"): describes what a commit would do against the catalog as it is now. It writes nothing.
 */
export async function previewCatalogImport({ db }: CatalogImportDeps, upload: ImportUpload): Promise<ImportPreview> {
  const { brandRecords, scentNotes, occasions, resolution } = await resolveCatalog(db, upload);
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

/** The downloadable example: the only database read is which bottle sizes are enabled right now. */
export async function catalogImportTemplate({ db }: CatalogImportDeps) {
  const sizes = await repository.listBottleSizes(db);
  return buildCatalogTemplate(sizes.filter((size) => size.enabled).map((size) => size.sizeMl));
}

const CONSECUTIVE_FAILURES = 3;
const emptyCounts = (): ImportResultCounts => ({ created: 0, reused: 0, skipped: 0, leftOut: 0, failed: 0, notAttempted: 0 });

export interface CommitDeps {
  db: Db;
  /** Needed only when a logo is written; the preview and a file without logos never reach the store. */
  storage: () => ObjectStorage;
  now?: () => number;
}

/** What a single described record's own transaction did: it made the record, or found it already there (a concurrent import won). */
type TaxonomyWrite = { id: string } | "exists";

/**
 * Writes one brand, scent note or occasion in its own transaction with its own audit event (spec "Commit"). A logo is
 * processed again, stored with the acting admin as uploader and made public with the record; if the transaction
 * fails, nothing of it stays. A unique violation on the English name means another import got there first: the
 * record is reused, not an error.
 */
async function writeTaxonomy(deps: CommitDeps, context: AuditContext, record: ImportTaxonomyRecord, files: ReadonlyMap<string, Buffer>): Promise<TaxonomyWrite> {
  let promotion: Promotion | undefined;
  let staged: string | undefined;
  try {
    const id = await deps.db.transaction(async (tx) => {
      const input: Record<string, unknown> = { nameEn: record.nameEn!, nameFa: record.nameFa ?? null };
      if (record.image) {
        const body = files.get(record.image.file);
        if (!body) throw new Error("image_file_missing");
        const media = await stageImage(tx, deps.storage(), { userId: context.actorUserId }, { purpose: record.kind === "brand" ? "brand" : "scent-note", body });
        staged = media.objectKey;
        Object.assign(input, { imageMediaObjectId: media.id, imageAltEn: record.image.altEn, imageAltFa: record.image.altFa });
      }
      const created =
        record.kind === "brand"
          ? await createBrandIn(tx, { storage: record.image ? deps.storage() : undefined }, context, input as never)
          : await (record.kind === "scent-note" ? scentNoteService : occasionService).createIn(tx, { storage: record.image ? deps.storage() : undefined }, context, input as never);
      promotion = created.promotion;
      return created.id;
    });
    if (promotion) await discardStagingCopy(deps.storage(), promotion);
    return { id };
  } catch (error) {
    if (staged && !promotion) await deps.storage().remove("private", staged).catch(() => undefined);
    if (error instanceof DomainError && error.data?.code === "duplicate_name") return "exists";
    throw error;
  }
}

/**
 * The import commit (spec "Commit"): checks the fingerprint, reads the files again and decides everything against
 * the catalog as it is now (the preview is never used), then writes the described brands, scent notes and occasions
 * in file order, each in its own transaction with its own audit event. A record that fails unexpectedly is reported
 * and the next is tried; after three in a row, or after the deadline, the rest is reported as not attempted. The
 * `catalog.import` event with counts only closes the commit in its own transaction.
 */
export async function commitCatalogImport(deps: CommitDeps, context: AuditContext, upload: ImportUpload): Promise<ImportResults> {
  const requestId = context.correlationId ?? "";
  if (upload.fields.fingerprint !== fingerprintOf(upload)) throw new DomainError(409, "Conflict", "import_file_changed");
  const startedAt = (deps.now ?? Date.now)();
  const { parsed, brandRecords, scentNotes, occasions, resolution } = await resolveCatalog(deps.db, upload);
  // Perfumes are committed by the next slice; until then a file that would create one is refused before anything is written.
  if (resolution.perfumes.some((perfume) => perfume.outcome === "published" || perfume.outcome === "draft")) throw new DomainError(422, "Unprocessable Entity", "import_perfumes_pending");

  const files = new Map(upload.files.map((file) => [file.name, file.data]));
  const eventContext: AuditContext = { ...context, summaryExtra: { import: true } };
  const entries: ImportResultEntry[] = [];
  let consecutive = 0;
  let stopped: "consecutive_failures" | "deadline" | null = null;
  for (const record of [...brandRecords, ...scentNotes, ...occasions]) {
    const base = { kind: record.kind, path: record.path, nameEn: record.nameEn };
    if (record.outcome === "reuse") entries.push({ ...base, outcome: "reused" });
    else if (record.outcome === "left_out") entries.push({ ...base, outcome: "left_out", ...(record.reasons[0] ? { reason: record.reasons[0] } : {}) });
    else if (stopped || (deps.now ?? Date.now)() - startedAt >= IMPORT_CAPS.commitDeadlineMs) {
      stopped ??= "deadline";
      entries.push({ ...base, outcome: "not_attempted", reason: { code: "not_attempted", path: record.path, params: { reason: stopped } } });
    } else {
      try {
        const written = await writeTaxonomy(deps, eventContext, record, files);
        consecutive = 0;
        entries.push(written === "exists" ? { ...base, outcome: "reused" } : { ...base, outcome: "created", id: written.id });
      } catch (error) {
        consecutive += 1;
        if (consecutive >= CONSECUTIVE_FAILURES) stopped = "consecutive_failures";
        // Only the kind, the path and the error's own code are logged: never file text.
        writeLog("error", "catalog import record failed", { kind: record.kind, path: record.path, code: (error as { code?: string }).code ?? (error as Error).name }, requestId);
        entries.push({ ...base, outcome: "failed", reason: { code: "commit_failed", path: record.path, params: { requestId } } });
      }
    }
  }
  for (const perfume of resolution.perfumes) {
    const base = { kind: "perfume" as const, path: perfume.path, nameEn: perfume.nameEn };
    const reason: ImportReason | undefined = perfume.reasons[0];
    entries.push({ ...base, outcome: perfume.outcome === "skipped" ? "skipped" : "left_out", ...(reason ? { reason } : {}) });
  }

  const results = summarize(requestId, entries);
  await auditedTransaction(deps.db, { actorUserId: context.actorUserId, ...(context.correlationId ? { correlationId: context.correlationId } : {}) }, async () => ({
    result: null,
    audit: {
      action: "catalog.import",
      entityType: "catalog_import",
      changeSummary: {
        created: { perfumesPublished: results.counts.perfumes.published, perfumesDraft: results.counts.perfumes.draft, brands: results.counts.brands.created, scentNotes: results.counts.scentNotes.created, occasions: results.counts.occasions.created },
        reused: results.totals.reused,
        skipped: results.totals.skipped,
        leftOut: results.totals.leftOut,
        failed: results.totals.failed,
        notAttempted: results.totals.notAttempted,
        file: { records: parsed.brands.length + parsed.scentNotes.length + parsed.occasions.length + parsed.perfumes.length, images: upload.files.length },
      },
    },
  }));
  return results;
}

/** Counts the entries of a commit per kind and in total. */
function summarize(requestId: string, entries: ImportResultEntry[]): ImportResults {
  const counts = { perfumes: { ...emptyCounts(), published: 0, draft: 0 }, brands: emptyCounts(), scentNotes: emptyCounts(), occasions: emptyCounts() };
  const key = { created: "created", reused: "reused", skipped: "skipped", left_out: "leftOut", failed: "failed", not_attempted: "notAttempted" } as const;
  const group = { perfume: counts.perfumes, brand: counts.brands, "scent-note": counts.scentNotes, occasion: counts.occasions } as const;
  const totals = emptyCounts();
  for (const entry of entries) {
    group[entry.kind][key[entry.outcome]] += 1;
    totals[key[entry.outcome]] += 1;
    if (entry.kind === "perfume" && entry.outcome === "created" && entry.status) counts.perfumes[entry.status] += 1;
  }
  return { requestId, totals, counts, entries };
}
