/**
 * Blog listing & category pagination math (.specs/blog/spec.md "Variant A — Editorial Magazine").
 * Page 1 shows 1 featured lead card + 18 smaller cards (19 items); pages 2+ show 18 smaller cards
 * (6 rows × 3 columns on desktop, 9 × 2 on tablet) so full pages have zero orphan grid holes.
 */
export const BLOG_PAGE_1_SIZE = 19;
export const BLOG_PAGE_SIZE = 18;

/** Maximum items returned on a given 1-indexed blog listing page. */
export function blogPageLimit(page: number): number {
  return page <= 1 ? BLOG_PAGE_1_SIZE : BLOG_PAGE_SIZE;
}

/** Zero-based SQL OFFSET for a given 1-indexed blog listing page. */
export function blogPageOffset(page: number): number {
  if (page <= 1) return 0;
  return BLOG_PAGE_1_SIZE + (page - 2) * BLOG_PAGE_SIZE;
}

/** Total number of pages for `total` published articles (0 when empty). */
export function blogTotalPages(total: number): number {
  if (total <= 0) return 0;
  if (total <= BLOG_PAGE_1_SIZE) return 1;
  return 1 + Math.ceil((total - BLOG_PAGE_1_SIZE) / BLOG_PAGE_SIZE);
}

/** Combined pagination window for a 1-indexed page and total count. */
export function blogPageRange(page: number, total: number): { limit: number; offset: number; totalPages: number } {
  const safePage = Number.isInteger(page) && page >= 1 ? page : 1;
  return {
    limit: blogPageLimit(safePage),
    offset: blogPageOffset(safePage),
    totalPages: blogTotalPages(total),
  };
}
