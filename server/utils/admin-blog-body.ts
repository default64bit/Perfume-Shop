import { createError, readBody, type H3Event } from "h3";
import type { z } from "zod";
import { unsupportedContent } from "./domain-errors";

/**
 * Validates an admin Blog Article request body: any Zod issue inside `bodyFa` or `bodyEn`
 * (disallowed ProseMirror node/mark/attribute/nesting/link/cap) returns `422 unsupported_content`
 * per ADR-0035; all other schema errors return the standard `400 validation_failed`.
 */
export async function parseBlogArticleBody<T extends z.ZodType>(event: H3Event, schema: T): Promise<z.output<T>> {
  const parsed = schema.safeParse(await readBody(event));
  if (parsed.success) return parsed.data;

  const unsupportedBodyFields = new Set<string>();
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const root = issue.path[0];
    if (root === "bodyFa" || root === "bodyEn") unsupportedBodyFields.add(root);
    (fieldErrors[issue.path.join(".") || "body"] ??= []).push(issue.message);
  }
  if (unsupportedBodyFields.size > 0) {
    throw unsupportedContent([...unsupportedBodyFields]);
  }
  throw createError({
    statusCode: 400,
    statusMessage: "Bad Request",
    data: { code: "validation_failed", fieldErrors },
  });
}
