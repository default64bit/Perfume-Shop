import { Node, mergeAttributes, type NodeViewRenderer } from "@tiptap/core";
import Blockquote from "@tiptap/extension-blockquote";
import Bold from "@tiptap/extension-bold";
import Document from "@tiptap/extension-document";
import Heading from "@tiptap/extension-heading";
import Italic from "@tiptap/extension-italic";
import Link from "@tiptap/extension-link";
import { BulletList, ListItem, OrderedList } from "@tiptap/extension-list";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { Dropcursor, Gapcursor, UndoRedo } from "@tiptap/extensions";
import { VueNodeViewRenderer } from "@tiptap/vue-3";
import BlogEditorImageNodeView from "~/components/admin/blog/BlogEditorImageNodeView.vue";
import BlogEditorPerfumeNodeView from "~/components/admin/blog/BlogEditorPerfumeNodeView.vue";
import type { AdminBlogPerfumePickerItem } from "~~/shared/schemas/admin-blog";
import { isAllowedLinkUrl } from "~~/shared/utils/rich-text-link";

// The Tiptap 3 schema of the Blog article editor (ADR-0035): assembled from single extensions, never the starter
// kit, and narrowed to exactly what `blogBodySchema` accepts. This file is imported only by the client-only editor
// component, so no Tiptap code reaches a storefront bundle.

export interface BlogEditorLookups {
  resolveMediaUrl: (mediaObjectId: string) => string | undefined;
  resolvePerfume: (perfumeId: string) => AdminBlogPerfumePickerItem | undefined;
}

/** A link mark with a typed `kind`: `external` keeps `href`, `perfume` a `perfumeId`, `shop` a locale-neutral `path`. */
const TypedLink = Link.extend({
  addAttributes() {
    return {
      kind: { default: null, parseHTML: (element) => element.getAttribute("data-link-kind"), renderHTML: (attributes) => (attributes.kind ? { "data-link-kind": attributes.kind } : {}) },
      href: { default: null },
      perfumeId: { default: null, parseHTML: (element) => element.getAttribute("data-perfume-id"), renderHTML: (attributes) => (attributes.perfumeId ? { "data-perfume-id": attributes.perfumeId } : {}) },
      path: { default: null, parseHTML: (element) => element.getAttribute("data-shop-path"), renderHTML: (attributes) => (attributes.path ? { "data-shop-path": attributes.path } : {}) },
    };
  },
});

export const ArticleImage: Node<BlogEditorLookups> = Node.create<BlogEditorLookups>({
  name: "articleImage",
  group: "articleBlock",
  atom: true,
  selectable: true,
  draggable: false,
  addOptions() {
    return { resolveMediaUrl: () => undefined, resolvePerfume: () => undefined };
  },
  addAttributes() {
    return { mediaObjectId: { default: null }, alt: { default: "" }, caption: { default: null } };
  },
  parseHTML() {
    return [{ tag: "figure[data-article-image]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["figure", mergeAttributes({ "data-article-image": "" }, HTMLAttributes)];
  },
  addNodeView(): NodeViewRenderer {
    return VueNodeViewRenderer(BlogEditorImageNodeView);
  },
});

export const PerfumeCard: Node<BlogEditorLookups> = Node.create<BlogEditorLookups>({
  name: "perfumeCard",
  group: "articleBlock",
  atom: true,
  selectable: true,
  draggable: false,
  addOptions() {
    return { resolveMediaUrl: () => undefined, resolvePerfume: () => undefined };
  },
  addAttributes() {
    return { perfumeId: { default: null } };
  },
  parseHTML() {
    return [{ tag: "div[data-perfume-card]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-perfume-card": "" }, HTMLAttributes)];
  },
  addNodeView(): NodeViewRenderer {
    return VueNodeViewRenderer(BlogEditorPerfumeNodeView);
  },
});

export function createBlogEditorExtensions(lookups: BlogEditorLookups) {
  return [
    // `articleBlock` nodes live only at the top level: they are not in the `block` group, so lists and blockquotes cannot hold them.
    Document.extend({ content: "(block | articleBlock)+" }),
    Paragraph,
    Text,
    Heading.configure({ levels: [2, 3] }),
    Bold,
    Italic,
    BulletList,
    // Plain numbering: no `start`/`type` attributes (the AST has none).
    OrderedList.extend({ addAttributes: () => ({}) }),
    ListItem.extend({ content: "paragraph" }),
    Blockquote.extend({ content: "paragraph+" }),
    TypedLink.configure({
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
      defaultProtocol: "https",
      isAllowedUri: (url) => url == null || url === "" || isAllowedLinkUrl(url),
      HTMLAttributes: { rel: "noopener noreferrer", target: null, class: null },
    }),
    ArticleImage.configure(lookups),
    PerfumeCard.configure(lookups),
    Gapcursor,
    Dropcursor,
    UndoRedo,
  ];
}

/** Drops everything a clipboard can carry that the article schema must never take (media blocks, scripts, styling). */
export function stripPastedHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll("script, style, iframe, object, embed, img, picture, video, audio, svg, form, [data-article-image], [data-perfume-card]").forEach((element) => element.remove());
  parsed.body.querySelectorAll("*").forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      if (!["href"].includes(attribute.name)) element.removeAttribute(attribute.name);
    }
  });
  return parsed.body.innerHTML;
}
