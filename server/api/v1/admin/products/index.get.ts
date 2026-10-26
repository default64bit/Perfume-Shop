import { productListQuerySchema } from "../../../../../shared/schemas/admin-products";
import { listAdminProducts } from "../../../../services/admin-products.service";
import { imageOwnerDeps } from "../../../../utils/admin-handlers";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-products");
  return listAdminProducts(imageOwnerDeps(), parseQuery(event, productListQuerySchema));
});
