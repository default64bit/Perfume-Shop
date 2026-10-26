import type { Executor } from "../database/types";
import { currentSlugOfPublished } from "../repositories/catalog-detail.repository";

const PERFUME_PATH = /^(\/en)?\/perfume\/([^/]+)\/?$/;

/**
 * The permanent redirect for a perfume page whose slug is a historical one (catalog-browsing "Perfume
 * route"): the same locale prefix and query string, the current slug. Returns null when the path is
 * not a perfume page, the slug is already current, or no published perfume ever held it (the page
 * then renders the current perfume or the storefront 404 itself).
 */
export async function resolvePerfumeRedirect(db: Executor, pathname: string, search: string): Promise<string | null> {
  const match = PERFUME_PATH.exec(pathname);
  if (!match) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(match[2]!);
  } catch {
    return null;
  }
  const current = await currentSlugOfPublished(db, slug);
  if (!current || current === slug) return null;
  return `${match[1] ?? ""}/perfume/${encodeURIComponent(current)}${search}`;
}
