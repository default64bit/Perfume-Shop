import type { ComputedRef, InjectionKey } from "vue";
import type { ProductSection } from "~~/shared/utils/publication-readiness";
import type { ProductForm } from "~/utils/product-form";

/** What the product page shares with its section components: the form, its field errors, and which sections are editable. */
export interface ProductFormContext {
  form: ProductForm;
  /** One message code per field (`nameFa`, `detailRows.0.labelFa`, ...), from the client checks or the API. */
  errors: Record<string, string>;
  canEdit: (section: ProductSection) => boolean;
  clearError: (field: string) => void;
  /** The enabled bottle sizes: each gets a price field on the Prices tab. */
  enabledSizes: ComputedRef<{ id: string; sizeMl: number }[]>;
  /** An image field reports that it is uploading (or done), so the page can hold the save until uploads finish. */
  setUploading: (key: string, uploading: boolean) => void;
}

export const productFormKey: InjectionKey<ProductFormContext> = Symbol("product-form");

export function useProductFormContext(): ProductFormContext {
  const context = inject(productFormKey);
  if (!context) throw new Error("the product form context is not provided");
  return context;
}
