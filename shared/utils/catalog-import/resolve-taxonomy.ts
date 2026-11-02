import type { ImportReason, ImportTaxonomyEntry, ImportTaxonomyKind, ImportTaxonomyRecord } from "../../schemas/admin-catalog-import";
import type { ParsedEntry } from "./parse";

/** How a name is compared within one kind: the ends trimmed, English case ignored. Internal spaces and letter variants stay different. */
export const identityKey = (nameEn: string) => nameEn.trim().toLowerCase();

/** A record of the catalog as it is now, found by the same identity. */
export interface ExistingTaxonomy {
  nameEn: string;
  nameFa: string | null;
}

type Attribute = "nameFa" | "image.file" | "image.altEn" | "image.altFa";
const ATTRIBUTES: Attribute[] = ["nameFa", "image.file", "image.altEn", "image.altFa"];

const valueOf = (entry: ImportTaxonomyEntry, attribute: Attribute): string | undefined => {
  const value = attribute === "nameFa" ? entry.nameFa : entry.image?.[attribute.slice(6) as "file" | "altEn" | "altFa"];
  return value ? value : undefined;
};

const reason = (code: ImportReason["code"], path: string, params: ImportReason["params"] = {}): ImportReason => ({ code, path, params });

/**
 * Applies the identity-and-conflict rules of the spec to one kind. Entries that are valid on their own are grouped
 * by English name; each group becomes one record: reused when the name is already in the catalog (unchanged, with a
 * warning for anything the file wrote that is not applied), created when it is new, or left out when it conflicts
 * with itself or lacks a Persian name. An entry without a usable English name is never merged with another.
 * Records come out in file order, by the first entry of each name.
 */
export function resolveTaxonomy(kind: ImportTaxonomyKind, entries: ParsedEntry[], existing: ReadonlyMap<string, ExistingTaxonomy>): ImportTaxonomyRecord[] {
  const groups = new Map<string, ParsedEntry[]>();
  const order: (string | ParsedEntry)[] = [];
  for (const entry of entries) {
    if (!entry.value) {
      order.push(entry);
      continue;
    }
    const key = identityKey(entry.value.nameEn);
    const group = groups.get(key);
    if (group) group.push(entry);
    else {
      groups.set(key, [entry]);
      order.push(key);
    }
  }

  return order.map((item): ImportTaxonomyRecord => {
    if (typeof item !== "string") return { kind, path: item.path, nameEn: null, nameFa: null, outcome: "left_out", image: null, reasons: item.reasons, warnings: [] };
    const group = groups.get(item)!;
    return resolveGroup(kind, group, existing.get(item));
  });
}

function resolveGroup(kind: ImportTaxonomyKind, group: ParsedEntry[], current: ExistingTaxonomy | undefined): ImportTaxonomyRecord {
  const first = group[0]!;
  const name = first.value!.nameEn;
  const warnings: ImportReason[] = [];
  const spellings = [...new Set(group.map((entry) => entry.value!.nameEn))];
  if (spellings.length > 1) warnings.push(reason("spellings_folded", first.path, { variants: spellings }));

  const supplied = (attribute: Attribute) => [...new Set(group.flatMap((entry) => valueOf(entry.value!, attribute) ?? []))];
  const disagreeing = ATTRIBUTES.filter((attribute) => supplied(attribute).length > 1);
  const anyImage = ATTRIBUTES.slice(1).some((attribute) => supplied(attribute).length > 0);
  const base = { kind, path: first.path, nameEn: name };

  if (current) {
    if (disagreeing.length) warnings.push(reason("file_disagrees", first.path, { kind, name: current.nameEn }));
    const suppliedFa = supplied("nameFa");
    if (suppliedFa.length && suppliedFa.some((value) => value !== current.nameFa)) warnings.push(reason("existing_not_updated", `${first.path}.nameFa`, { attribute: "nameFa" }));
    if (anyImage) warnings.push(reason(kind === "occasion" ? "occasion_image_ignored" : "existing_not_updated", `${first.path}.image`, kind === "occasion" ? {} : { attribute: "image" }));
    return { ...base, nameEn: current.nameEn, nameFa: current.nameFa, outcome: "reuse", image: null, reasons: [reason("name_exists", first.path, { kind, name: current.nameEn })], warnings };
  }

  if (disagreeing.length) {
    const reasons = disagreeing.map((attribute) => reason("name_conflict", `${first.path}.${attribute === "nameFa" ? "nameFa" : `image.${attribute.slice(6)}`}`, { kind, name, attribute }));
    return { ...base, nameFa: null, outcome: "left_out", image: null, reasons, warnings };
  }

  const [nameFa] = supplied("nameFa");
  if (kind !== "brand" && !nameFa) {
    return { ...base, nameFa: null, outcome: "left_out", image: null, reasons: [reason("persian_name_required", `${first.path}.nameFa`, { kind })], warnings };
  }
  if (group.length > 1) warnings.push(reason("identical_repeat", first.path, { kind, name }));

  let image: ImportTaxonomyRecord["image"] = null;
  if (kind === "occasion") {
    if (anyImage) warnings.push(reason("occasion_image_ignored", `${first.path}.image`));
  } else {
    const [file] = supplied("image.file");
    const [altEn] = supplied("image.altEn");
    const [altFa] = supplied("image.altFa");
    if (!file && (altEn || altFa)) warnings.push(reason("alt_without_image", `${first.path}.image`));
    else if (file && !(altEn && altFa)) warnings.push(reason("image_dropped_missing_alt", `${first.path}.image`));
    else if (file && altEn && altFa) image = { file, altEn, altFa };
  }
  return { ...base, nameFa: nameFa ?? null, outcome: "create", image, reasons: [], warnings };
}

/** Counts a kind's records for the preview tiles. */
export function countTaxonomy(records: ImportTaxonomyRecord[]) {
  return {
    created: records.filter((record) => record.outcome === "create").length,
    reused: records.filter((record) => record.outcome === "reuse").length,
    leftOut: records.filter((record) => record.outcome === "left_out").length,
  };
}
