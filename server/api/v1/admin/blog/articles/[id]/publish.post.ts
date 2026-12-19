import { adminBlogArticleLocaleActionSchema } from "../../../../../../../shared/schemas/admin-blog";
import { publishAdminBlogArticle } from "../../../../../../services/admin-blog.service";
import { auditContext, imageOwnerDeps, uuidParam } from "../../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../../utils/parse-body";
import { requirePermission } from "../../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-blog");
  const id = uuidParam(event);
  const input = await parseBody(event, adminBlogArticleLocaleActionSchema);
  return publishAdminBlogArticle(imageOwnerDeps(), auditContext(event, actor), id, input);
});
