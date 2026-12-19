import { getRequestHeader, setResponseStatus } from "h3";
import { z } from "zod";
import { MEDIA_PURPOSES } from "../../../../shared/constants/database-enums";
import type { PermissionKey } from "../../../../shared/constants/permissions";
import { uploadStagedImage } from "../../../services/admin-media.service";
import { DomainError } from "../../../utils/domain-errors";
import { MAX_UPLOAD_BYTES } from "../../../utils/image-processing";
import { useObjectStorage } from "../../../utils/object-storage";
import { parseQuery } from "../../../utils/parse-query";
import { readLimited } from "../../../utils/read-limited-body";
import { requirePermission } from "../../../utils/require-auth";

// Each purpose is gated by the permission of the record it is for (admin-media spec).
const PURPOSE_PERMISSION: Record<(typeof MEDIA_PURPOSES)[number], PermissionKey> = {
  brand: "manage-brands",
  "scent-note": "manage-scent-notes",
  product: "manage-product-images",
  about: "manage-shop-content",
  promotion: "manage-discounts",
  blog: "manage-blog",
};

/**
 * One raw binary body per request (the CSRF guard allowlists exactly this route and keeps its
 * Origin check). The claimed Content-Type is never used: the real type is sniffed from the bytes.
 */
export default defineEventHandler(async (event) => {
  const { purpose } = parseQuery(event, z.object({ purpose: z.enum(MEDIA_PURPOSES) }));
  const actor = await requirePermission(event, PURPOSE_PERMISSION[purpose]);
  const length = Number(getRequestHeader(event, "content-length"));
  const body = await readLimited(event.node.req, MAX_UPLOAD_BYTES, Number.isNaN(length) ? undefined : length);
  if (body.byteLength === 0) throw new DomainError(415, "Unsupported Media Type", "unsupported_type");
  const media = await uploadStagedImage({ db: useDb(), storage: useObjectStorage() }, { userId: actor.userId }, { purpose, body });
  setResponseStatus(event, 201);
  return media;
});
