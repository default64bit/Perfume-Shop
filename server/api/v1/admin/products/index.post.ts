import { productDocumentSchema } from "../../../../../shared/schemas/admin-products";
import { createProduct } from "../../../../services/admin-products.service";
import { auditContext, imageOwnerDeps } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// Creates a draft from the same document the form edits. The service checks each changed section
// against the admin's permissions (`403 forbidden_section`).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "create-products");
  const input = await parseBody(event, productDocumentSchema);
  const document = await createProduct(imageOwnerDeps(), actor, auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return document;
});
