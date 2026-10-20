import type { TaxonomyKind } from "../schemas/admin-taxonomy";

/** Per record type: its admin API path and its i18n namespace (scent notes and occasions share the UI). */
export const TAXONOMY_UI: Record<TaxonomyKind, { api: string; namespace: string; navKey: string; /** Set for record types that carry an image (the upload purpose). */ imagePurpose?: "scent-note" }> = {
  "scent-note": { api: "/api/v1/admin/scent-notes", namespace: "admin.scentNotes", navKey: "scent-notes", imagePurpose: "scent-note" },
  occasion: { api: "/api/v1/admin/occasions", namespace: "admin.occasions", navKey: "occasions" },
};
