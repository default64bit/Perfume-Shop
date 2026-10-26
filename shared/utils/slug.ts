/** Product URL slugs (products spec): lower-case ASCII words joined by single hyphens, at most 120 characters. */
export const SLUG_MAX_LENGTH = 120;
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The format the database check also enforces (`perfume_slugs_url_safe`), plus the length limit. */
export function isValidSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(slug);
}

/**
 * The initial slug for a perfume, generated from its English name: accents dropped, everything
 * that is not a letter or digit becomes a single hyphen. Empty when the name has nothing usable
 * (for example a Persian-only name), so the caller leaves the slug unset.
 */
export function slugFromName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/, "");
}
