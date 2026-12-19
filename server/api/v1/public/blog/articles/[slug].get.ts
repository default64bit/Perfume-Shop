import { getRouterParam } from "h3";
import { publicBlogArticleDetailQuerySchema } from "../../../../../../shared/schemas/blog-public";
import { isValidSlug } from "../../../../../../shared/utils/slug";
import { getPublicBlogArticle } from "../../../../../services/public-blog.service";
import { DomainError } from "../../../../../utils/domain-errors";
import { parseQuery } from "../../../../../utils/parse-query";

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, "slug") ?? "";
  if (!isValidSlug(slug)) throw new DomainError(404, "Not Found", "not_found");
  const { locale } = parseQuery(event, publicBlogArticleDetailQuerySchema);
  return getPublicBlogArticle(
    { db: useDb(), mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl },
    slug,
    locale,
  );
});
