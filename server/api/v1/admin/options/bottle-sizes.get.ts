import { enabledSizeOptions } from "../../../../services/admin-products.service";
import { requireAnyPermission } from "../../../../utils/require-auth";

// Read-only: the enabled bottle sizes, open to everyone who works on products or on their prices.
export default defineEventHandler(async (event) => {
  await requireAnyPermission(event, ["view-products", "create-products", "edit-products", "manage-product-prices", "manage-bottle-sizes"]);
  return enabledSizeOptions({ db: useDb() });
});
