// Pure helpers behind the public About page (about-page spec): the meta description cut, the head's reciprocal
// hreflang pair, the active-language view of the public read and the absolute og:image URL.

import type { PublicAbout } from "../schemas/admin-shop-content";

export const ABOUT_DESCRIPTION_MAX = 160;

/** The excerpt on one line, cut at a word boundary within 160 characters (a single long word is cut hard). */
export function aboutDescription(excerpt: string): string {
  const text = excerpt.replace(/\s+/g, " ").trim();
  if (text.length <= ABOUT_DESCRIPTION_MAX) return text;
  const head = text.slice(0, ABOUT_DESCRIPTION_MAX);
  // The cut fell exactly before a space when the next character is one; otherwise back up to the last space.
  const boundary = text[ABOUT_DESCRIPTION_MAX] === " " ? ABOUT_DESCRIPTION_MAX : head.lastIndexOf(" ");
  return (boundary > 0 ? head.slice(0, boundary) : head).trim();
}

/** The reciprocal `hreflang` pair for the About page plus `x-default` (the Persian page). `origin` is the site origin. */
export function aboutAlternates(origin: string): { hreflang: string; href: string }[] {
  const base = origin.replace(/\/+$/, "");
  return [
    { hreflang: "fa-IR", href: `${base}/about` },
    { hreflang: "en", href: `${base}/en/about` },
    { hreflang: "x-default", href: `${base}/about` },
  ];
}

export interface LocalizedAbout {
  excerpt: string;
  bodyHtml: string;
  highlights: { title: string; line: string }[];
  hero?: { url: string; width: number; height: number; alt: string };
}

/** The published About in one language, or `null` before the first save (or when the read is incomplete). */
export function localizedAbout(about: PublicAbout | undefined, lang: "fa" | "en"): LocalizedAbout | null {
  if (!about?.published || !about.excerpt || !about.bodyHtml) return null;
  return {
    excerpt: about.excerpt[lang],
    bodyHtml: about.bodyHtml[lang],
    highlights: (about.highlights ?? []).map((item) => ({ title: item.title[lang], line: item.line[lang] })),
    ...(about.hero && { hero: { url: about.hero.url, width: about.hero.width, height: about.hero.height, alt: about.hero.alt[lang] } }),
  };
}

/** `og:image` needs an absolute URL; a media URL served from the same origin is made absolute with the site origin. */
export function absoluteUrl(url: string, origin: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${origin.replace(/\/+$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
}
