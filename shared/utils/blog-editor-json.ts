import type { BlogBodyDoc } from "../schemas/blog-body";

/**
 * Converts the Tiptap editor's `getJSON()` document into the strict Blog body AST that the API stores
 * (ADR-0035). The editor schema already forbids almost everything the AST forbids, so this only drops what
 * Tiptap adds on its own (null attributes, empty `marks`, empty text, an all-empty document) and shapes the
 * typed link marks. It never invents content; the server's `blogBodySchema` stays the trust boundary.
 */

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null);

function toMark(mark: unknown, allowLinks: boolean): Json | null {
  if (!isRecord(mark)) return null;
  if (mark.type === "bold" || mark.type === "italic") return { type: mark.type };
  if (mark.type !== "link" || !allowLinks) return null;
  const attrs = isRecord(mark.attrs) ? mark.attrs : {};
  const perfumeId = str(attrs.perfumeId);
  const path = str(attrs.path);
  const href = str(attrs.href);
  // The typed `kind` decides; a pasted plain `<a href>` has no kind and is an external link.
  if (attrs.kind === "perfume" && perfumeId) return { type: "link", attrs: { kind: "perfume", perfumeId } };
  if (attrs.kind === "shop" && path) return { type: "link", attrs: { kind: "shop", path } };
  if ((attrs.kind === "external" || attrs.kind == null) && href) return { type: "link", attrs: { kind: "external", href } };
  return null;
}

function toText(node: Json, allowMarks: boolean): Json | null {
  const text = typeof node.text === "string" ? node.text : "";
  if (text.length === 0) return null;
  if (!allowMarks || !Array.isArray(node.marks)) return { type: "text", text };
  const seen = new Set<string>();
  const marks: Json[] = [];
  for (const raw of node.marks) {
    const mark = toMark(raw, true);
    if (!mark || seen.has(mark.type as string)) continue;
    seen.add(mark.type as string);
    marks.push(mark);
  }
  return marks.length > 0 ? { type: "text", text, marks } : { type: "text", text };
}

function toInline(content: unknown, allowMarks: boolean): Json[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((child) => (isRecord(child) && child.type === "text" ? [toText(child, allowMarks)].filter((n): n is Json => n !== null) : []));
}

function toParagraph(node: unknown): Json {
  const content = isRecord(node) ? toInline(node.content, true) : [];
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
}

function toListItems(content: unknown): Json[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((item) => {
    if (!isRecord(item) || item.type !== "listItem") return [];
    const paragraphs = (Array.isArray(item.content) ? item.content : []).filter((p) => isRecord(p) && p.type === "paragraph").map(toParagraph);
    return paragraphs.length > 0 ? [{ type: "listItem", content: paragraphs }] : [];
  });
}

function toBlock(node: unknown): Json | null {
  if (!isRecord(node)) return null;
  const attrs = isRecord(node.attrs) ? node.attrs : {};
  switch (node.type) {
    case "paragraph":
      return toParagraph(node);
    case "heading": {
      const content = toInline(node.content, false);
      const level = attrs.level === 3 ? 3 : 2;
      return content.length > 0 ? { type: "heading", attrs: { level }, content } : { type: "heading", attrs: { level } };
    }
    case "bulletList":
    case "orderedList": {
      const content = toListItems(node.content);
      return content.length > 0 ? { type: node.type, content } : null;
    }
    case "blockquote": {
      const content = (Array.isArray(node.content) ? node.content : []).filter((p) => isRecord(p) && p.type === "paragraph").map(toParagraph);
      return content.length > 0 ? { type: "blockquote", content } : null;
    }
    case "articleImage": {
      const mediaObjectId = str(attrs.mediaObjectId);
      if (!mediaObjectId) return null;
      const caption = str(attrs.caption);
      return { type: "articleImage", attrs: { mediaObjectId, alt: typeof attrs.alt === "string" ? attrs.alt : "", ...(caption ? { caption } : {}) } };
    }
    case "perfumeCard": {
      const perfumeId = str(attrs.perfumeId);
      return perfumeId ? { type: "perfumeCard", attrs: { perfumeId } } : null;
    }
    default:
      return null;
  }
}

/** True when a normalized block carries nothing visible (an empty paragraph or heading). */
const isBlankBlock = (block: Json) => (block.type === "paragraph" || block.type === "heading") && !Array.isArray(block.content);

/**
 * The AST for an editor document, or `null` when the document is empty (no blocks, or only empty paragraphs and
 * headings) so an untouched editor stores `null` instead of a lone `<p></p>`.
 */
export function toBlogBodyDoc(editorJson: unknown): BlogBodyDoc | null {
  if (!isRecord(editorJson) || !Array.isArray(editorJson.content)) return null;
  const blocks = editorJson.content.map(toBlock).filter((block): block is Json => block !== null);
  if (blocks.length === 0 || blocks.every(isBlankBlock)) return null;
  return { type: "doc", content: blocks } as unknown as BlogBodyDoc;
}

/** The empty document the editor starts from when an Article has no body for the locale. */
export const emptyEditorDoc = (): BlogBodyDoc => ({ type: "doc", content: [{ type: "paragraph" }] });

/** JSON with sorted object keys, so two equal documents compare equal whatever order their keys were built in. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) =>
    nested && typeof nested === "object" && !Array.isArray(nested) ? Object.fromEntries(Object.entries(nested as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : nested,
  );
}
