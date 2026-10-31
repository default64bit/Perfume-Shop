/** One part of a `multipart/form-data` body. The filename is untrusted text: compare it as a string, never use it as a path. */
export interface MultipartPart {
  name: string;
  filename?: string;
  data: Buffer;
}

/** The boundary of a `multipart/form-data` content type, or null when it is some other type. */
export function multipartBoundary(contentType: string | undefined): string | null {
  const match = /^multipart\/form-data\s*;(?:.*;)?\s*boundary=(?:"([^"]{1,200})"|([^;\s"]{1,200}))/i.exec(contentType ?? "");
  return match ? (match[1] ?? match[2] ?? null) : null;
}

function headerParams(value: string): Record<string, string> {
  const params: Record<string, string> = {};
  for (const match of value.matchAll(/;\s*([A-Za-z*-]+)=(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/g)) {
    params[match[1]!.toLowerCase()] = (match[2] ?? match[3] ?? "").replace(/\\(.)/g, "$1");
  }
  return params;
}

/**
 * Splits an in-memory multipart body (already read under a size cap) into its parts. Strict enough for the import:
 * a part needs a `Content-Disposition` with a name; anything malformed is a null return, never a guess.
 */
export function parseMultipart(body: Buffer, boundary: string): MultipartPart[] | null {
  const delimiter = Buffer.from(`--${boundary}`);
  const parts: MultipartPart[] = [];
  let position = body.indexOf(delimiter);
  if (position < 0) return null;
  for (;;) {
    position += delimiter.length;
    // `--` after a delimiter closes the body; otherwise a line break follows.
    if (body.subarray(position, position + 2).toString("latin1") === "--") return parts;
    if (body.subarray(position, position + 2).toString("latin1") !== "\r\n") return null;
    position += 2;
    const headerEnd = body.indexOf("\r\n\r\n", position);
    if (headerEnd < 0) return null;
    const headers = body.subarray(position, headerEnd).toString("utf8").split("\r\n");
    const next = body.indexOf(Buffer.from(`\r\n--${boundary}`), headerEnd + 4);
    if (next < 0) return null;
    const disposition = headers.find((line) => /^content-disposition\s*:/i.test(line));
    const params = disposition ? headerParams(disposition) : {};
    if (!disposition || params.name === undefined) return null;
    parts.push({ name: params.name, ...(params.filename !== undefined ? { filename: params.filename } : {}), data: body.subarray(headerEnd + 4, next) });
    position = next + 2;
  }
}
