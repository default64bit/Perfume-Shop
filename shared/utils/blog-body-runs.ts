import type { Locale } from "../constants/database-enums";
import type { BlogInlineTextNode, BlogLinkAttrs } from "../schemas/blog-body";
import type { PerfumeCard } from "../schemas/perfume-card";
import { localizedPath } from "./locale-path";

export interface StyledTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

export type InlineRunSegment =
  | { type: "text"; run: StyledTextRun }
  | { type: "link"; attrs: BlogLinkAttrs; runs: StyledTextRun[] };

export type ResolvedInlineLink =
  | { kind: "internal"; to: string }
  | { kind: "external"; href: string };

function linkKey(attrs: BlogLinkAttrs): string {
  switch (attrs.kind) {
    case "external":
      return `external:${attrs.href}`;
    case "perfume":
      return `perfume:${attrs.perfumeId}`;
    case "shop":
      return `shop:${attrs.path}`;
  }
}

/**
 * Groups adjacent inline text nodes sharing an identical `link` mark into one link segment so
 * `BlogBodyRenderer` emits a single `<a>` / `<NuxtLink>` wrapping nested `<strong>` / `<em>` runs
 * (ADR-0035, .specs/blog/spec.md).
 */
export function groupInlineRuns(nodes: readonly BlogInlineTextNode[] | undefined): InlineRunSegment[] {
  if (!nodes || nodes.length === 0) return [];
  const segments: InlineRunSegment[] = [];
  let activeLinkKey: string | null = null;

  for (const node of nodes) {
    let bold = false;
    let italic = false;
    let link: BlogLinkAttrs | null = null;
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") bold = true;
      else if (mark.type === "italic") italic = true;
      else if (mark.type === "link") link = mark.attrs;
    }

    const run: StyledTextRun = { text: node.text, bold, italic };
    if (!link) {
      activeLinkKey = null;
      segments.push({ type: "text", run });
      continue;
    }

    const key = linkKey(link);
    const prev = segments[segments.length - 1];
    if (prev && prev.type === "link" && activeLinkKey === key) {
      prev.runs.push(run);
    } else {
      activeLinkKey = key;
      segments.push({ type: "link", attrs: link, runs: [run] });
    }
  }

  return segments;
}

/**
 * Resolves a typed `link` mark to a safe navigation target, or `null` when a `perfume` link points
 * to an archived/draft Perfume (rendered as plain text with zero 404 link).
 */
export function resolveInlineLink(
  attrs: BlogLinkAttrs,
  locale: Locale,
  perfumes: Readonly<Record<string, Pick<PerfumeCard, "slug">>>,
): ResolvedInlineLink | null {
  switch (attrs.kind) {
    case "external":
      return { kind: "external", href: attrs.href };
    case "shop":
      return { kind: "internal", to: localizedPath(attrs.path, locale) };
    case "perfume": {
      const target = perfumes[attrs.perfumeId];
      if (!target?.slug) return null;
      return { kind: "internal", to: localizedPath(`/perfume/${encodeURIComponent(target.slug)}`, locale) };
    }
  }
}
