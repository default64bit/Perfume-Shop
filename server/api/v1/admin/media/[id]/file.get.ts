import { setResponseHeader } from "h3";
import { readMediaFile } from "../../../../../services/admin-media.service";
import { uuidParam } from "../../../../../utils/admin-handlers";
import { useObjectStorage } from "../../../../../utils/object-storage";
import { requireAnyPermission } from "../../../../../utils/require-auth";

// Admin preview of a stored image, including a private (staged or draft) one that has no public URL.
export default defineEventHandler(async (event) => {
  await requireAnyPermission(event, ["view-products", "manage-brands", "manage-scent-notes", "manage-product-images", "manage-shop-content", "manage-blog"]);
  const { buffer, mimeType } = await readMediaFile({ db: useDb(), storage: useObjectStorage() }, uuidParam(event));
  setResponseHeader(event, "content-type", mimeType);
  setResponseHeader(event, "x-content-type-options", "nosniff");
  return buffer;
});
