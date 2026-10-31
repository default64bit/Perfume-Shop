import { getRequestHeader, type H3Event } from "h3";
import { IMPORT_CAPS, IMPORT_CATALOG_PART } from "../../shared/constants/catalog-import";
import { DomainError } from "./domain-errors";
import { multipartBoundary, parseMultipart } from "./multipart";
import { readLimited } from "./read-limited-body";

/** The parts of an import request: the JSON document, the image files by the filename the document refers to, and the plain fields. */
export interface ImportUpload {
  catalog: Buffer;
  files: { name: string; data: Buffer }[];
  fields: Record<string, string>;
}

const overCap = (cap: "catalogPartBytes" | "imageFiles", limit: number, actual: number) =>
  new DomainError(422, "Unprocessable Entity", "import_over_cap", { cap, limit, actual });

/**
 * Reads an import request (spec "Caps"): `multipart/form-data` only, a declared length over the body cap is `413`
 * before any byte is read and a longer stream stops at the cap. h3's multipart reader is deliberately not used, as it
 * buffers without a limit. Nothing here touches the file system; filenames stay strings.
 */
export async function readImportUpload(event: H3Event): Promise<ImportUpload> {
  const boundary = multipartBoundary(getRequestHeader(event, "content-type"));
  if (!boundary) throw new DomainError(415, "Unsupported Media Type", "unsupported_media_type");
  const declared = Number(getRequestHeader(event, "content-length"));
  const body = await readLimited(event.node.req, IMPORT_CAPS.bodyBytes, Number.isNaN(declared) ? undefined : declared);
  const parts = parseMultipart(body, boundary);
  if (!parts) throw new DomainError(400, "Bad Request", "malformed_multipart");

  const catalogParts = parts.filter((part) => part.name === IMPORT_CATALOG_PART);
  if (catalogParts.length !== 1) throw new DomainError(422, "Unprocessable Entity", "import_invalid_file", { issues: [{ code: "catalog_part_required", path: "" }] });
  const catalog = catalogParts[0]!.data;
  if (catalog.byteLength > IMPORT_CAPS.catalogPartBytes) throw overCap("catalogPartBytes", IMPORT_CAPS.catalogPartBytes, catalog.byteLength);

  const files = parts.filter((part) => part.name !== IMPORT_CATALOG_PART && part.filename !== undefined).map((part) => ({ name: part.filename!, data: part.data }));
  if (files.length > IMPORT_CAPS.imageFiles) throw overCap("imageFiles", IMPORT_CAPS.imageFiles, files.length);
  const fields: Record<string, string> = {};
  for (const part of parts) if (part.filename === undefined && part.name !== IMPORT_CATALOG_PART) fields[part.name] = part.data.toString("utf8");
  return { catalog, files, fields };
}
