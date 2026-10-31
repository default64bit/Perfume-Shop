// The admin catalog import (.specs/admin-catalog-import/spec.md): the file format marker and the caps. These are
// starting values, accepted without sizing them to a real first catalog; the browser pre-checks them for speed and
// the server is authoritative.
export const IMPORT_FORMAT = "perfume-shop-catalog";
export const IMPORT_VERSION = 1;
/** The reserved top-level key of the downloadable template; a file that still carries it is refused. */
export const IMPORT_EXAMPLE_KEY = "_example";

const MIB = 1024 * 1024;
export const IMPORT_CAPS = {
  bodyBytes: 96 * MIB,
  catalogPartBytes: 2 * MIB,
  perfumes: 50,
  /** Brand, scent note and occasion entries share one budget. */
  taxonomyEntries: 100,
  imageFiles: 150,
  imagesPerPerfume: 10,
  detailRowsPerPerfume: 30,
  imageBytes: 10 * MIB,
  commitDeadlineMs: 4 * 60 * 1000,
} as const;

/** The multipart part that holds the JSON document. */
export const IMPORT_CATALOG_PART = "catalog";

/** The caps a count can break, named in `import_over_cap`. */
export const IMPORT_CAP_NAMES = ["perfumes", "taxonomyEntries", "imageFiles", "catalogPartBytes"] as const;
export type ImportCapName = (typeof IMPORT_CAP_NAMES)[number];

/** The closed list of reason codes this part of the import can produce (the spec's reason-code table owns the full list). */
export const IMPORT_REASON_CODES = [
  "unknown_key",
  "invalid_value",
  "persian_name_required",
  "name_conflict",
  "name_exists",
  "existing_not_updated",
  "file_disagrees",
  "image_dropped_missing_alt",
  "alt_without_image",
  "occasion_image_ignored",
  "spellings_folded",
  "identical_repeat",
  "perfume_identity_missing",
  "slug_repeated_in_file",
  "slug_exists",
  "unknown_bottle_size",
  "size_disabled_ignored",
  "multiple_primary_images",
  "primary_defaulted",
  "duplicate_image_in_perfume",
  "image_path_invalid",
  "image_file_missing",
  "image_unsupported_type",
  "image_too_large",
  "image_not_decodable",
  "image_too_many_pixels",
  "image_animated",
  "reference_blocked",
  "reference_unresolved",
  "unreferenced_file",
  "commit_failed",
  "not_attempted",
  "import_perfumes_pending",
] as const;
export type ImportReasonCode = (typeof IMPORT_REASON_CODES)[number];
