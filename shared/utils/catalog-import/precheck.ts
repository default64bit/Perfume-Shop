import { IMPORT_CAPS, type ImportCapName } from "../../constants/catalog-import";

export interface PrecheckInput {
  /** Size of the catalog file in bytes. */
  catalogBytes: number;
  /** The catalog file's text, to count its lists; null when it could not be read. */
  catalogText: string | null;
  imageCount: number;
  totalBytes: number;
}

export type PrecheckResult =
  | { problem: "over_cap"; cap: ImportCapName; limit: number; actual: number }
  | { problem: "body_too_large"; limit: number; actual: number }
  | { problem: "unreadable" };

/**
 * The browser's quick look at a selection (spec "Caps"): counts and sizes, so an over-cap file is named before
 * anything is uploaded. Advisory only; the server decides. Returns the first problem, or null.
 */
export function precheckImport(input: PrecheckInput): PrecheckResult | null {
  if (input.catalogBytes > IMPORT_CAPS.catalogPartBytes) return { problem: "over_cap", cap: "catalogPartBytes", limit: IMPORT_CAPS.catalogPartBytes, actual: input.catalogBytes };
  if (input.imageCount > IMPORT_CAPS.imageFiles) return { problem: "over_cap", cap: "imageFiles", limit: IMPORT_CAPS.imageFiles, actual: input.imageCount };
  if (input.totalBytes > IMPORT_CAPS.bodyBytes) return { problem: "body_too_large", limit: IMPORT_CAPS.bodyBytes, actual: input.totalBytes };
  if (input.catalogText !== null) {
    let root: unknown;
    try {
      root = JSON.parse(input.catalogText.charCodeAt(0) === 0xfeff ? input.catalogText.slice(1) : input.catalogText);
    } catch {
      return { problem: "unreadable" };
    }
    if (typeof root === "object" && root !== null && !Array.isArray(root)) {
      const count = (key: string) => (Array.isArray((root as Record<string, unknown>)[key]) ? ((root as Record<string, unknown[]>)[key] as unknown[]).length : 0);
      if (count("perfumes") > IMPORT_CAPS.perfumes) return { problem: "over_cap", cap: "perfumes", limit: IMPORT_CAPS.perfumes, actual: count("perfumes") };
      const entries = count("brands") + count("scentNotes") + count("occasions");
      if (entries > IMPORT_CAPS.taxonomyEntries) return { problem: "over_cap", cap: "taxonomyEntries", limit: IMPORT_CAPS.taxonomyEntries, actual: entries };
    }
  }
  return null;
}
