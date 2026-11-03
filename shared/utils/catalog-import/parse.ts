import type { z } from "zod";
import { IMPORT_CAPS, IMPORT_EXAMPLE_KEY, IMPORT_FORMAT, IMPORT_VERSION, type ImportCapName } from "../../constants/catalog-import";
import {
  importBrandEntrySchema,
  importOccasionEntrySchema,
  importPerfumeEntrySchema,
  type ImportPerfumeEntry,
  importScentNoteEntrySchema,
  type ImportReason,
  type ImportTaxonomyEntry,
} from "../../schemas/admin-catalog-import";

/** Why a whole file is refused (nothing is read from it): the HTTP answer is 422 with this code. */
export class ImportFileError extends Error {
  constructor(
    readonly code: "import_invalid_file" | "import_is_template" | "import_over_cap",
    readonly detail: { issues?: { code: string; path: string }[]; cap?: ImportCapName; limit?: number; actual?: number } = {},
  ) {
    super(code);
    this.name = "ImportFileError";
  }
}

/** One entry of a list: the value when it is valid, else the reasons it is left out. */
export interface ParsedEntry {
  path: string;
  value: ImportTaxonomyEntry | null;
  reasons: ImportReason[];
}

/** One perfume of the list: the value when it is valid, else the reasons it is left out. */
export interface ParsedPerfume {
  path: string;
  value: ImportPerfumeEntry | null;
  reasons: ImportReason[];
}

export interface ParsedCatalog {
  brands: ParsedEntry[];
  scentNotes: ParsedEntry[];
  occasions: ParsedEntry[];
  perfumes: ParsedPerfume[];
  perfumeCount: number;
}

const TOP_LEVEL_KEYS = new Set(["format", "version", "brands", "scentNotes", "occasions", "perfumes"]);

const joinPath = (base: string, segments: PropertyKey[]) =>
  segments.reduce<string>((path, segment) => (typeof segment === "number" ? `${path}[${segment}]` : path ? `${path}.${String(segment)}` : String(segment)), base);

export function reasonsOf(issues: z.core.$ZodIssue[], base: string): ImportReason[] {
  const reasons: ImportReason[] = [];
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) reasons.push({ code: "unknown_key", path: joinPath(base, [...issue.path, key]), params: {} });
      continue;
    }
    const schemaCode =
      issue.code === "too_big" && issue.origin === "string" ? "too_long" : ["required", "too_long", "too_many"].includes(issue.message) ? issue.message : issue.code === "too_big" && issue.origin === "array" ? "too_many" : "invalid";
    // A price is keyed by its size, so its field is `prices`; everything else names its own key.
    const field = issue.path[0] === "prices" ? "prices" : String(issue.path[issue.path.length - 1] ?? "");
    reasons.push({ code: "invalid_value", path: joinPath(base, issue.path), params: { field, schemaCode } });
  }
  return reasons;
}

/** A leading byte order mark is ignored (editors such as Notepad add one). */
export const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads the `catalog` document. Parsing is strict and never guesses (spec "The import file"): a leading byte order
 * mark is ignored; text that is not JSON, a wrong or missing `format`/`version` or an unknown top-level key refuses
 * the whole file; the template's `_example` line is refused as such; a count over a cap is `import_over_cap`.
 */
export function parseCatalogDocument(source: Buffer | string): ParsedCatalog {
  const text = stripBom(typeof source === "string" ? source : source.toString("utf8"));
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new ImportFileError("import_invalid_file", { issues: [{ code: "invalid_json", path: "" }] });
  }
  if (!isObject(root)) throw new ImportFileError("import_invalid_file", { issues: [{ code: "invalid_type", path: "" }] });
  if (IMPORT_EXAMPLE_KEY in root) throw new ImportFileError("import_is_template");

  const issues: { code: string; path: string }[] = [];
  if (root.format !== IMPORT_FORMAT) issues.push({ code: "invalid_format", path: "format" });
  if (root.version !== IMPORT_VERSION) issues.push({ code: "invalid_version", path: "version" });
  for (const key of Object.keys(root)) if (!TOP_LEVEL_KEYS.has(key)) issues.push({ code: "unknown_key", path: key });
  for (const key of ["brands", "scentNotes", "occasions", "perfumes"] as const) {
    if (root[key] !== undefined && !Array.isArray(root[key])) issues.push({ code: "invalid_type", path: key });
  }
  if (issues.length) throw new ImportFileError("import_invalid_file", { issues });

  const list = (key: "brands" | "scentNotes" | "occasions" | "perfumes") => (root[key] as unknown[] | undefined) ?? [];
  const perfumeCount = list("perfumes").length;
  if (perfumeCount > IMPORT_CAPS.perfumes) throw new ImportFileError("import_over_cap", { cap: "perfumes", limit: IMPORT_CAPS.perfumes, actual: perfumeCount });
  const entries = list("brands").length + list("scentNotes").length + list("occasions").length;
  if (entries > IMPORT_CAPS.taxonomyEntries) throw new ImportFileError("import_over_cap", { cap: "taxonomyEntries", limit: IMPORT_CAPS.taxonomyEntries, actual: entries });

  const read = (key: "brands" | "scentNotes" | "occasions", schema: typeof importBrandEntrySchema): ParsedEntry[] =>
    list(key).map((raw, index) => {
      const path = `${key}[${index}]`;
      const parsed = schema.safeParse(raw);
      return parsed.success ? { path, value: parsed.data, reasons: [] } : { path, value: null, reasons: reasonsOf(parsed.error.issues, path) };
    });

  const perfumes = list("perfumes").map((raw, index): ParsedPerfume => {
    const path = `perfumes[${index}]`;
    const parsed = importPerfumeEntrySchema.safeParse(raw);
    return parsed.success ? { path, value: parsed.data, reasons: [] } : { path, value: null, reasons: reasonsOf(parsed.error.issues, path) };
  });

  return {
    perfumes,
    brands: read("brands", importBrandEntrySchema),
    scentNotes: read("scentNotes", importScentNoteEntrySchema),
    occasions: read("occasions", importOccasionEntrySchema),
    perfumeCount,
  };
}
