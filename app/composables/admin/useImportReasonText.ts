import type { ImportReason } from "~~/shared/schemas/admin-catalog-import";

/** Words an import reason in the admin's language: a message for the code, filled with its parameters. File text stays plain text. */
export function useImportReasonText() {
  const { t, te } = useI18n();
  const attribute = (name: unknown) => {
    const key = String(name).replace(/\.(\w)/g, (_, c: string) => c.toUpperCase());
    const path = `admin.importCatalog.reasons.attributes.${key === "imageAltEn" || key === "imageAltFa" || key === "imageFile" ? key : key}`;
    return te(path) ? t(path) : String(name);
  };
  const kind = (value: unknown) => (te(`admin.importCatalog.kinds.${value}`) ? t(`admin.importCatalog.kinds.${value}`) : String(value ?? ""));
  return (reason: ImportReason): string => {
    const p = reason.params;
    const key = `admin.importCatalog.reasons.${reason.code}`;
    if (!te(key)) return reason.code;
    return t(key, {
      field: String(p.field ?? ""),
      why: te(`admin.importCatalog.reasons.schema.${p.schemaCode}`) ? t(`admin.importCatalog.reasons.schema.${p.schemaCode}`) : String(p.schemaCode ?? ""),
      kind: kind(p.kind),
      attribute: attribute(p.attribute),
      variants: Array.isArray(p.variants) ? p.variants.join(", ") : "",
    });
  };
}
