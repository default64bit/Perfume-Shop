import sanitizeHtml from "sanitize-html";
import { isAllowedLinkUrl } from "../../shared/utils/rich-text-link";

// The server side of the constrained rich-text contract (ADR-0028, .specs/shop-content/spec.md): an allow-list
// sanitizer on `sanitize-html` that decides what is stored. The editor's schema is only a convenience; this is
// the trust boundary. Anything the sanitizer removes (beyond whitespace) rejects the save, nothing is silently altered.

const REL = "noopener noreferrer";

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ["h2", "h3", "p", "ul", "ol", "li", "a"],
  allowedAttributes: { a: ["href", "rel"] },
  allowedSchemes: ["https", "http", "mailto", "tel"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
    // A link keeps only a valid `href` (plus the fixed `rel`); without one it is dropped by the filter below.
    a: (tagName, attribs) => {
      const href = attribs.href;
      const attributes: sanitizeHtml.Attributes = href !== undefined && isAllowedLinkUrl(href) ? { href: href.trim(), rel: REL } : {};
      return { tagName, attribs: attributes };
    },
  },
  exclusiveFilter: (frame) => frame.tag === "a" && !frame.attribs.href,
};

const ENTITIES: [RegExp, string][] = [
  [/&nbsp;|&#160;|&#xa0;/gi, " "],
  [/&quot;|&#34;|&#x22;/gi, '"'],
  [/&#39;|&#x27;|&apos;/gi, "'"],
  [/&lt;/gi, "<"],
  [/&gt;/gi, ">"],
  [/&amp;/gi, "&"],
];

/** The form compared on both sides: whitespace, the fixed `rel` and the spelling of the common entities do not count as a change. */
function comparable(html: string): string {
  let text = html.replace(new RegExp(` rel="${REL}"`, "g"), "");
  for (const [pattern, replacement] of ENTITIES) text = text.replace(pattern, replacement);
  return text
    .replace(/[\s\u00a0]+/g, " ")
    .replace(/>\s+</g, "><")
    .trim();
}

export interface SanitizedRichText {
  /** The sanitized HTML, the only value that is stored. */
  html: string;
  /** True when sanitizing removed or rewrote anything beyond whitespace; the caller rejects the save. */
  changed: boolean;
}

export function sanitizeRichText(input: string): SanitizedRichText {
  const html = sanitizeHtml(input, OPTIONS).trim();
  return { html, changed: comparable(input) !== comparable(html) };
}

/** The visible text of a stored body, for the "has something to read" check. */
export function richTextToPlain(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;|\u00a0/g, " ")
    .trim();
}
