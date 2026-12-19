import { z } from "zod";
import { isAllowedInternalShopPath } from "../utils/blog-link";
import { isAllowedLinkUrl } from "../utils/rich-text-link";

/** Per-locale editorial bounds enforced at the API trust boundary (ADR-0035, .specs/admin-blog/spec.md). */
export const BLOG_BODY_MAX_VISIBLE_CHARS = 50_000;
export const BLOG_BODY_MAX_JSON_BYTES = 256 * 1024;
export const BLOG_BODY_MAX_IMAGES = 20;
export const BLOG_BODY_MAX_PERFUME_CARDS = 10;
export const BLOG_INLINE_IMAGE_ALT_MAX_LENGTH = 150;
export const BLOG_INLINE_IMAGE_CAPTION_MAX_LENGTH = 200;

const utf8Encoder = new TextEncoder();

export const blogLinkAttrsSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("external"),
    href: z.string().min(1).max(2048).refine(isAllowedLinkUrl, "unsupported_link"),
  }),
  z.strictObject({
    kind: z.literal("perfume"),
    perfumeId: z.string().uuid(),
  }),
  z.strictObject({
    kind: z.literal("shop"),
    path: z.string().min(1).max(500).refine(isAllowedInternalShopPath, "unsupported_link"),
  }),
]);
export type BlogLinkAttrs = z.infer<typeof blogLinkAttrsSchema>;

export const blogBoldMarkSchema = z.strictObject({ type: z.literal("bold") });
export const blogItalicMarkSchema = z.strictObject({ type: z.literal("italic") });
export const blogLinkMarkSchema = z.strictObject({
  type: z.literal("link"),
  attrs: blogLinkAttrsSchema,
});

export const blogInlineMarkSchema = z.discriminatedUnion("type", [
  blogBoldMarkSchema,
  blogItalicMarkSchema,
  blogLinkMarkSchema,
]);
export type BlogInlineMark = z.infer<typeof blogInlineMarkSchema>;

function hasUniqueMarkTypes(marks: readonly BlogInlineMark[]): boolean {
  const seen = new Set<BlogInlineMark["type"]>();
  for (const mark of marks) {
    if (seen.has(mark.type)) return false;
    seen.add(mark.type);
  }
  return true;
}

/** Text inside H2/H3 headings: no marks are permitted (ADR-0035). */
export const blogHeadingTextNodeSchema = z.strictObject({
  type: z.literal("text"),
  text: z.string().min(1),
});
export type BlogHeadingTextNode = z.infer<typeof blogHeadingTextNodeSchema>;

/** Text inside paragraphs, list items, and blockquotes: bold, italic, and typed links allowed. */
export const blogInlineTextNodeSchema = z.strictObject({
  type: z.literal("text"),
  text: z.string().min(1),
  marks: z.array(blogInlineMarkSchema).max(3).refine(hasUniqueMarkTypes, "duplicate_mark_type").optional(),
});
export type BlogInlineTextNode = z.infer<typeof blogInlineTextNodeSchema>;

export const blogHeadingNodeSchema = z.strictObject({
  type: z.literal("heading"),
  attrs: z.strictObject({
    level: z.union([z.literal(2), z.literal(3)]),
  }),
  content: z.array(blogHeadingTextNodeSchema).optional(),
});
export type BlogHeadingNode = z.infer<typeof blogHeadingNodeSchema>;

export const blogParagraphNodeSchema = z.strictObject({
  type: z.literal("paragraph"),
  content: z.array(blogInlineTextNodeSchema).optional(),
});
export type BlogParagraphNode = z.infer<typeof blogParagraphNodeSchema>;

export const blogListItemNodeSchema = z.strictObject({
  type: z.literal("listItem"),
  content: z.array(blogParagraphNodeSchema).min(1),
});
export type BlogListItemNode = z.infer<typeof blogListItemNodeSchema>;

/** Plain bullet list with no attributes (ADR-0035). */
export const blogBulletListNodeSchema = z.strictObject({
  type: z.literal("bulletList"),
  content: z.array(blogListItemNodeSchema).min(1),
});
export type BlogBulletListNode = z.infer<typeof blogBulletListNodeSchema>;

/** Plain ordered list with no attributes (`addAttributes() => ({})`, ADR-0035). */
export const blogOrderedListNodeSchema = z.strictObject({
  type: z.literal("orderedList"),
  content: z.array(blogListItemNodeSchema).min(1),
});
export type BlogOrderedListNode = z.infer<typeof blogOrderedListNodeSchema>;

/** Blockquote containing `paragraph+` only — no nested lists, headings, blockquotes, images, or cards. */
export const blogBlockquoteNodeSchema = z.strictObject({
  type: z.literal("blockquote"),
  content: z.array(blogParagraphNodeSchema).min(1),
});
export type BlogBlockquoteNode = z.infer<typeof blogBlockquoteNodeSchema>;

/** Top-level-only atomic inline image backed by `media_objects` (`purpose = 'blog'`). */
export const blogArticleImageNodeSchema = z.strictObject({
  type: z.literal("articleImage"),
  attrs: z.strictObject({
    mediaObjectId: z.string().uuid(),
    alt: z.string().max(BLOG_INLINE_IMAGE_ALT_MAX_LENGTH),
    caption: z.string().max(BLOG_INLINE_IMAGE_CAPTION_MAX_LENGTH).nullable().optional(),
  }),
});
export type BlogArticleImageNode = z.infer<typeof blogArticleImageNodeSchema>;

/** Top-level-only atomic inline Perfume card hydrated server-side via `perfumeCards()`. */
export const blogPerfumeCardNodeSchema = z.strictObject({
  type: z.literal("perfumeCard"),
  attrs: z.strictObject({
    perfumeId: z.string().uuid(),
  }),
});
export type BlogPerfumeCardNode = z.infer<typeof blogPerfumeCardNodeSchema>;

export const blogTopLevelNodeSchema = z.discriminatedUnion("type", [
  blogHeadingNodeSchema,
  blogParagraphNodeSchema,
  blogBulletListNodeSchema,
  blogOrderedListNodeSchema,
  blogBlockquoteNodeSchema,
  blogArticleImageNodeSchema,
  blogPerfumeCardNodeSchema,
]);
export type BlogTopLevelNode = z.infer<typeof blogTopLevelNodeSchema>;

const blogBodyDocumentBaseSchema = z.strictObject({
  type: z.literal("doc"),
  content: z.array(blogTopLevelNodeSchema).min(1),
});

export type BlogBodyDoc = z.infer<typeof blogBodyDocumentBaseSchema>;

function paragraphText(node: BlogParagraphNode): string {
  return (node.content ?? []).map((child) => child.text).join("");
}

/** Extracts visible prose text from a validated Blog ProseMirror JSON AST (including captions, excluding image alt). */
export function extractBlogBodyVisibleText(doc: BlogBodyDoc | null | undefined): string {
  if (!doc) return "";
  const parts: string[] = [];
  for (const node of doc.content) {
    switch (node.type) {
      case "heading": {
        const text = (node.content ?? []).map((child) => child.text).join("");
        if (text) parts.push(text);
        break;
      }
      case "paragraph": {
        const text = paragraphText(node);
        if (text) parts.push(text);
        break;
      }
      case "bulletList":
      case "orderedList": {
        for (const item of node.content) {
          for (const para of item.content) {
            const text = paragraphText(para);
            if (text) parts.push(text);
          }
        }
        break;
      }
      case "blockquote": {
        for (const para of node.content) {
          const text = paragraphText(para);
          if (text) parts.push(text);
        }
        break;
      }
      case "articleImage": {
        if (node.attrs.caption) parts.push(node.attrs.caption);
        break;
      }
      case "perfumeCard":
        break;
    }
  }
  return parts.join("\n");
}

/** True when the body contains at least one non-whitespace visible character (required to publish). */
export function hasBlogBodyVisibleContent(doc: BlogBodyDoc | null | undefined): boolean {
  return extractBlogBodyVisibleText(doc).trim().length > 0;
}

/** Deduplicated `mediaObjectId`s referenced by `articleImage` blocks in document order. */
export function extractBlogBodyMediaIds(doc: BlogBodyDoc | null | undefined): string[] {
  if (!doc) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const node of doc.content) {
    if (node.type === "articleImage" && !seen.has(node.attrs.mediaObjectId)) {
      seen.add(node.attrs.mediaObjectId);
      ids.push(node.attrs.mediaObjectId);
    }
  }
  return ids;
}

export interface BlogBodyPerfumeRefs {
  cardPerfumeIds: string[];
  linkPerfumeIds: string[];
  allPerfumeIds: string[];
}

function collectParagraphPerfumeLinks(node: BlogParagraphNode, seen: Set<string>, out: string[]): void {
  for (const child of node.content ?? []) {
    for (const mark of child.marks ?? []) {
      if (mark.type === "link" && mark.attrs.kind === "perfume" && !seen.has(mark.attrs.perfumeId)) {
        seen.add(mark.attrs.perfumeId);
        out.push(mark.attrs.perfumeId);
      }
    }
  }
}

/** Deduplicated `perfumeId`s referenced by `perfumeCard` blocks and typed `perfume` link marks. */
export function extractBlogBodyPerfumeRefs(doc: BlogBodyDoc | null | undefined): BlogBodyPerfumeRefs {
  if (!doc) return { cardPerfumeIds: [], linkPerfumeIds: [], allPerfumeIds: [] };
  const cardSeen = new Set<string>();
  const cardPerfumeIds: string[] = [];
  const linkSeen = new Set<string>();
  const linkPerfumeIds: string[] = [];

  for (const node of doc.content) {
    switch (node.type) {
      case "perfumeCard":
        if (!cardSeen.has(node.attrs.perfumeId)) {
          cardSeen.add(node.attrs.perfumeId);
          cardPerfumeIds.push(node.attrs.perfumeId);
        }
        break;
      case "paragraph":
        collectParagraphPerfumeLinks(node, linkSeen, linkPerfumeIds);
        break;
      case "bulletList":
      case "orderedList":
        for (const item of node.content) {
          for (const para of item.content) collectParagraphPerfumeLinks(para, linkSeen, linkPerfumeIds);
        }
        break;
      case "blockquote":
        for (const para of node.content) collectParagraphPerfumeLinks(para, linkSeen, linkPerfumeIds);
        break;
      case "heading":
      case "articleImage":
        break;
    }
  }

  const allSeen = new Set<string>();
  const allPerfumeIds: string[] = [];
  for (const id of [...cardPerfumeIds, ...linkPerfumeIds]) {
    if (!allSeen.has(id)) {
      allSeen.add(id);
      allPerfumeIds.push(id);
    }
  }
  return { cardPerfumeIds, linkPerfumeIds, allPerfumeIds };
}

/** Returns `mediaObjectId`s of inline images whose `alt` text is blank (blocks publishing that locale). */
export function findBlankInlineImageAlts(doc: BlogBodyDoc | null | undefined): string[] {
  if (!doc) return [];
  const missing: string[] = [];
  for (const node of doc.content) {
    if (node.type === "articleImage" && node.attrs.alt.trim().length === 0) {
      missing.push(node.attrs.mediaObjectId);
    }
  }
  return missing;
}

/**
 * Strict Zod AST validator for Blog Article bodies (ADR-0035). Rejects any disallowed node, mark,
 * attribute, nesting, link scheme/path, duplicate `perfumeCard` ID, or editorial cap violation.
 * Route handlers translate failures to HTTP `422 unsupported_content`.
 */
export const blogBodySchema = blogBodyDocumentBaseSchema.superRefine((doc, ctx) => {
  const bytes = utf8Encoder.encode(JSON.stringify(doc)).byteLength;
  if (bytes > BLOG_BODY_MAX_JSON_BYTES) {
    ctx.addIssue({ code: "custom", message: "body_too_large" });
  }

  const visibleChars = Array.from(extractBlogBodyVisibleText(doc)).length;
  if (visibleChars > BLOG_BODY_MAX_VISIBLE_CHARS) {
    ctx.addIssue({ code: "custom", message: "body_too_long" });
  }

  let imageCount = 0;
  let cardCount = 0;
  const seenCardPerfumes = new Set<string>();

  for (let i = 0; i < doc.content.length; i += 1) {
    const node = doc.content[i]!;
    if (node.type === "articleImage") {
      imageCount += 1;
    } else if (node.type === "perfumeCard") {
      cardCount += 1;
      if (seenCardPerfumes.has(node.attrs.perfumeId)) {
        ctx.addIssue({
          code: "custom",
          path: ["content", i, "attrs", "perfumeId"],
          message: "duplicate_perfume_card",
        });
      } else {
        seenCardPerfumes.add(node.attrs.perfumeId);
      }
    }
  }

  if (imageCount > BLOG_BODY_MAX_IMAGES) {
    ctx.addIssue({ code: "custom", message: "too_many_images" });
  }
  if (cardCount > BLOG_BODY_MAX_PERFUME_CARDS) {
    ctx.addIssue({ code: "custom", message: "too_many_perfume_cards" });
  }
});
