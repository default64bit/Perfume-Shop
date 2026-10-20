import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminProductList, AdminProductRow, ProductListQuery } from "../../shared/schemas/admin-products";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-products.repository";
import { containsPattern } from "../repositories/search.repository";
import { publicMediaUrl } from "../utils/media-url";
import { previewUrlOf } from "./admin-media.service";

export interface ProductDeps {
  db: Db;
  /** The public media origin, to turn an object key into the image URL. */
  mediaBaseUrl?: string;
}

/** A public object has a public URL; a private one (a draft's image) is previewed through the admin file endpoint. */
const imageUrl = (image: repository.ProductImageRecord, mediaBaseUrl: string) =>
  image.bucket === "public" ? publicMediaUrl(mediaBaseUrl, image.objectKey) : previewUrlOf(image.mediaObjectId);

/** The admin Products list (admin-products spec): every status, newest-updated first, 20 per page. */
export async function listAdminProducts({ db, mediaBaseUrl = "" }: ProductDeps, query: ProductListQuery): Promise<AdminProductList> {
  const normalized = query.q ? normalizeSearchText(query.q) : "";
  const { rows, total } = await repository.listProducts(
    db,
    {
      pattern: normalized ? containsPattern(normalized) : undefined,
      status: query.status,
      availability: query.availability,
      brand: query.brand,
      gender: query.gender,
      temperature: query.temperature,
    },
    { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE },
  );
  const images = await repository.primaryImages(db, rows.map((row) => row.id));
  const items: AdminProductRow[] = rows.map((row) => {
    const image = images.get(row.id);
    return {
      id: row.id,
      slug: row.slug,
      name: { fa: row.nameFa, en: row.nameEn },
      brand: row.brandId && row.brandNameEn ? { id: row.brandId, nameEn: row.brandNameEn, nameFa: row.brandNameFa } : null,
      primaryImage: image ? { url: imageUrl(image, mediaBaseUrl), width: image.width, height: image.height, altFa: image.altFa, altEn: image.altEn } : null,
      status: row.status,
      availability: row.availability,
      gender: row.gender,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
  return { items, total, page: query.page, pageSize: ADMIN_PAGE_SIZE };
}
