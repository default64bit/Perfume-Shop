import { useMediaVariants } from "../../services/media-variants.service";
import { mediaVariantResponse } from "../../utils/media-variant-handler";
import { useObjectStorage } from "../../utils/object-storage";

// Storefront image variants (seo-and-performance "Responsive images"): `GET|HEAD /_media/<public key>?w=&h=&fit=&f=&q=`.
export default defineEventHandler((event) => mediaVariantResponse(event, useMediaVariants(useObjectStorage())));
