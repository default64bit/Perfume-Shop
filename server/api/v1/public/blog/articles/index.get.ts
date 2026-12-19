import { publicBlogArticlesQuerySchema } from "../../../../../../shared/schemas/blog-public";
import { listPublicBlogArticles } from "../../../../../services/public-blog.service";
import { parseQuery } from "../../../../../utils/parse-query";

export default defineEventHandler(async (event) => {
  const query = parseQuery(event, publicBlogArticlesQuerySchema);
  return listPublicBlogArticles(
    { db: useDb(), mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl },
    query,
  );
});
