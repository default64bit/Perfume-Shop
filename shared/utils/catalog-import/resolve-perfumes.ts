import type {
  ImportMentionRef,
  ImportPerfumeEntry,
  ImportPerfumeRecord,
  ImportReason,
  ImportRequirement,
  ImportTaxonomyKind,
  ImportTaxonomyRecord,
} from "../../schemas/admin-catalog-import";
import { evaluatePublicationReadiness, PUBLICATION_KEYS, type PublicationKey } from "../publication-readiness";
import { slugFromName } from "../slug";
import type { ParsedPerfume } from "./parse";
import { identityKey } from "./resolve-taxonomy";

export interface PerfumeResolveInput {
  perfumes: ParsedPerfume[];
  /** The file's own brand, note and occasion records, already resolved. */
  records: { brand: ImportTaxonomyRecord[]; "scent-note": ImportTaxonomyRecord[]; occasion: ImportTaxonomyRecord[] };
  /** The catalog's records by identity, for mentions the file does not describe (value: the stored English name). */
  existing: { brand: ReadonlyMap<string, string>; "scent-note": ReadonlyMap<string, string>; occasion: ReadonlyMap<string, string> };
  /** Slugs in use now, current and historical. */
  takenSlugs: ReadonlySet<string>;
  /** Every bottle size of the catalog with whether it is enabled at this moment. */
  sizes: readonly { sizeMl: number; enabled: boolean }[];
  /** The filenames of the image parts. */
  files: ReadonlySet<string>;
  /** Files that failed the image pipeline, with the reason code each earned. */
  imageDefects?: ReadonlyMap<string, ImportReason["code"]>;
  /** Image files that brand and note descriptions refer to (so they are not listed as unreferenced). */
  taxonomyFiles: ReadonlySet<string>;
}

export interface PerfumeResolution {
  perfumes: ImportPerfumeRecord[];
  /** Brands mentioned only by name by at least one perfume that will be created: they are created with it. */
  mentionedBrands: ImportTaxonomyRecord[];
  notices: ImportReason[];
}

const reason = (code: ImportReason["code"], path: string, params: ImportReason["params"] = {}): ImportReason => ({ code, path, params });

/** The slug a perfume would get: the explicit one, else the one derived from its English name (the way the product form derives it). */
export function slugOf(entry: ImportPerfumeEntry): { slug: string; derived: boolean } | null {
  if (entry.slug) return { slug: entry.slug, derived: false };
  const derived = entry.nameEn ? slugFromName(entry.nameEn) : "";
  return derived ? { slug: derived, derived: true } : null;
}

/** A file path the JSON may name: relative, `/` separators, no `..`, no backslash, no empty segment. */
export function isValidImportPath(file: string): boolean {
  if (file.startsWith("/") || file.includes("\\") || /^[a-z]:/i.test(file) || file.includes("\0")) return false;
  return file.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

const SIZE_KEY = /^[1-9]\d*$/;

function requirementsOf(entry: ImportPerfumeEntry, slug: string, brand: string | null, notes: string[], occasions: string[], priced: Record<string, number>, enabled: string[]): ImportRequirement[] {
  const result = evaluatePublicationReadiness(
    {
      nameFa: entry.nameFa,
      nameEn: entry.nameEn,
      descriptionFa: entry.descriptionFa,
      descriptionEn: entry.descriptionEn,
      slug,
      brandId: brand,
      noteIds: notes,
      occasionIds: occasions,
      gender: entry.gender,
      temperature: entry.temperature,
      detailRows: entry.detailRows ?? [],
      prices: priced,
      images: (entry.images ?? []).map((image) => ({ mediaObjectId: image.file, altFa: image.altFa, altEn: image.altEn })),
    },
    { enabledSizeIds: enabled },
  );
  const keyOf = (path: string): PublicationKey => {
    const head = path.split(".")[0]!;
    if (head === "nameFa" || head === "nameEn") return "names";
    if (head === "descriptionFa" || head === "descriptionEn") return "descriptions";
    if (head === "brandId") return "brand";
    if (head === "noteIds") return "notes";
    if (head === "occasionIds") return "occasions";
    if (head === "gender" || head === "temperature") return "attributes";
    if (head === "detailRows") return "rows";
    return head === "slug" || head === "prices" || head === "images" ? head : "slug";
  };
  const byKey = new Map<PublicationKey, string[]>();
  for (const path of Object.keys(result.fieldErrors)) byKey.set(keyOf(path), [...(byKey.get(keyOf(path)) ?? []), path]);
  return PUBLICATION_KEYS.map((key): ImportRequirement => {
    const met = !result.missing.includes(key);
    if (met) return { key, met, params: {} };
    const paths = byKey.get(key) ?? [];
    if (key === "prices") return { key, met, params: { missing: paths.filter((path) => path.startsWith("prices.")).map((path) => Number(path.slice(7))) } };
    return { key, met, params: { fields: paths } };
  });
}

/**
 * Applies the perfume rules of the spec ("Identity and conflicts", "Published or draft", "Images") to the parsed
 * perfumes. Pure: the catalog's state arrives as input. A perfume is skipped when its slug is taken, left out when the
 * file is defective or a reference does not resolve, otherwise published (every requirement met) or a draft.
 */
export function resolvePerfumes(input: PerfumeResolveInput): PerfumeResolution {
  const fileRecords = {
    brand: new Map(input.records.brand.filter((r) => r.nameEn).map((r) => [identityKey(r.nameEn!), r])),
    "scent-note": new Map(input.records["scent-note"].filter((r) => r.nameEn).map((r) => [identityKey(r.nameEn!), r])),
    occasion: new Map(input.records.occasion.filter((r) => r.nameEn).map((r) => [identityKey(r.nameEn!), r])),
  };
  const enabledSizes = input.sizes.filter((size) => size.enabled).map((size) => size.sizeMl);

  // Slugs first: two perfumes that resolve to the same slug (and are not skipped) are both left out.
  const slugCount = new Map<string, number>();
  for (const perfume of input.perfumes) {
    const found = perfume.value ? slugOf(perfume.value) : null;
    if (found && !input.takenSlugs.has(found.slug)) slugCount.set(found.slug, (slugCount.get(found.slug) ?? 0) + 1);
  }

  const mentionOnly: { key: string; name: string; path: string; perfumeIndex: number }[] = [];

  const perfumes = input.perfumes.map((perfume, index): ImportPerfumeRecord => {
    const empty: ImportPerfumeRecord = {
      path: perfume.path, outcome: "left_out", nameEn: null, nameFa: null, slug: null, slugDerived: false, brand: null, notes: [], occasions: [], gender: null, temperature: null,
      prices: {}, lowestPrice: null, images: [], detailRowCount: 0, requirements: [], reasons: [], warnings: [],
    };
    const entry = perfume.value;
    if (!entry) return { ...empty, reasons: perfume.reasons };
    const shown = { ...empty, nameEn: entry.nameEn || null, nameFa: entry.nameFa || null, gender: entry.gender ?? null, temperature: entry.temperature ?? null, detailRowCount: entry.detailRows?.length ?? 0 };

    const identity = slugOf(entry);
    if (!identity) return { ...shown, reasons: [reason("perfume_identity_missing", perfume.path)] };
    const withSlug = { ...shown, slug: identity.slug, slugDerived: identity.derived };
    if (input.takenSlugs.has(identity.slug)) return { ...withSlug, outcome: "skipped", reasons: [reason("slug_exists", `${perfume.path}${identity.derived ? ".nameEn" : ".slug"}`, { slug: identity.slug })] };
    if ((slugCount.get(identity.slug) ?? 0) > 1) return { ...withSlug, reasons: [reason("slug_repeated_in_file", `${perfume.path}${identity.derived ? ".nameEn" : ".slug"}`, { slug: identity.slug })] };

    const reasons: ImportReason[] = [];
    const warnings: ImportReason[] = [];

    // Mentions: every one must resolve, or the perfume is left out.
    const mentionOf = (kind: ImportTaxonomyKind, name: string, path: string): ImportMentionRef | null => {
      const key = identityKey(name);
      const described = fileRecords[kind].get(key);
      if (described) {
        if (described.outcome === "left_out") {
          reasons.push(reason("reference_blocked", path, { kind, name }));
          return null;
        }
        return { name: described.nameEn ?? name, isNew: described.outcome === "create" };
      }
      const stored = input.existing[kind].get(key);
      if (stored !== undefined) return { name: stored, isNew: false };
      if (kind === "brand") {
        mentionOnly.push({ key, name, path, perfumeIndex: index });
        return { name, isNew: true };
      }
      reasons.push(reason("reference_unresolved", path, { kind, name }));
      return null;
    };
    const listOf = (kind: "scent-note" | "occasion", names: string[] | undefined, field: "notes" | "occasions"): ImportMentionRef[] => {
      const seen = new Set<string>();
      const refs: ImportMentionRef[] = [];
      (names ?? []).forEach((name, at) => {
        const path = `${perfume.path}.${field}[${at}]`;
        const key = identityKey(name);
        if (seen.has(key)) {
          warnings.push(reason("identical_repeat", path, { kind, name }));
          return;
        }
        seen.add(key);
        const ref = mentionOf(kind, name, path);
        if (ref) refs.push(ref);
      });
      return refs;
    };
    const brand = entry.brand ? mentionOf("brand", entry.brand, `${perfume.path}.brand`) : null;
    const notes = listOf("scent-note", entry.notes, "notes");
    const occasions = listOf("occasion", entry.occasions, "occasions");

    // Prices by bottle size: unknown is an error, disabled is ignored with a warning.
    const priced: Record<string, number> = {};
    for (const [key, price] of Object.entries(entry.prices ?? {})) {
      const path = `${perfume.path}.prices.${key}`;
      const size = SIZE_KEY.test(key) ? input.sizes.find((candidate) => candidate.sizeMl === Number(key)) : undefined;
      if (!size) reasons.push(reason("unknown_bottle_size", path, { ml: key }));
      else if (!size.enabled) warnings.push(reason("size_disabled_ignored", path, { ml: size.sizeMl }));
      else priced[String(size.sizeMl)] = price;
    }

    // Images: path validity, repeats, the primary, and a matching part by exact name.
    const images = entry.images ?? [];
    const seenFiles = new Set<string>();
    images.forEach((image, at) => {
      const path = `${perfume.path}.images[${at}].file`;
      if (!isValidImportPath(image.file)) reasons.push(reason("image_path_invalid", path));
      else if (seenFiles.has(image.file)) reasons.push(reason("duplicate_image_in_perfume", path));
      else if (!input.files.has(image.file)) reasons.push(reason("image_file_missing", path));
      else if (input.imageDefects?.has(image.file)) reasons.push(reason(input.imageDefects.get(image.file)!, path));
      seenFiles.add(image.file);
    });
    const primaries = images.flatMap((image, at) => (image.primary ? [at] : []));
    if (primaries.length > 1) reasons.push(reason("multiple_primary_images", `${perfume.path}.images`));
    else if (images.length > 0 && primaries.length === 0) warnings.push(reason("primary_defaulted", `${perfume.path}.images`));
    const primaryAt = primaries[0] ?? 0;

    const base = {
      ...withSlug,
      brand,
      notes,
      occasions,
      prices: priced,
      lowestPrice: Object.values(priced).length ? Math.min(...Object.values(priced)) : null,
      images: images.map((image, at) => ({ file: image.file, primary: at === primaryAt })),
      warnings,
    };
    if (reasons.length) return { ...base, reasons };

    const requirements = requirementsOf(entry, identity.slug, brand?.name ?? null, notes.map((n) => n.name), occasions.map((o) => o.name), priced, enabledSizes.map(String));
    return { ...base, outcome: requirements.every((requirement) => requirement.met) ? "published" : "draft", requirements, reasons: [] };
  });

  // A brand mentioned only by name is created only when a perfume that mentions it will be created.
  const created = new Map<string, ImportTaxonomyRecord>();
  for (const item of mentionOnly) {
    const outcome = perfumes[item.perfumeIndex]!.outcome;
    if ((outcome !== "published" && outcome !== "draft") || created.has(item.key)) continue;
    created.set(item.key, { kind: "brand", path: item.path, nameEn: item.name, nameFa: null, outcome: "create", image: null, reasons: [], warnings: [] });
  }
  // A perfume left out must not claim its brand is new when another perfume's mention is what creates it.
  for (const item of mentionOnly) {
    const perfume = perfumes[item.perfumeIndex]!;
    if ((perfume.outcome === "left_out" || perfume.outcome === "skipped") && perfume.brand) perfume.brand = { ...perfume.brand, isNew: created.has(item.key) };
  }

  const referenced = new Set<string>(input.taxonomyFiles);
  for (const perfume of input.perfumes) for (const image of perfume.value?.images ?? []) referenced.add(image.file);
  const notices = [...input.files].filter((file) => !referenced.has(file)).sort().map((file) => reason("unreferenced_file", "", { file }));

  return { perfumes, mentionedBrands: [...created.values()], notices };
}

export function countPerfumes(perfumes: ImportPerfumeRecord[]) {
  const count = (outcome: ImportPerfumeRecord["outcome"]) => perfumes.filter((perfume) => perfume.outcome === outcome).length;
  return { published: count("published"), draft: count("draft"), skipped: count("skipped"), leftOut: count("left_out") };
}

/**
 * A brand or note that will be created with an image whose file is missing or fails the pipeline is left out (spec
 * "Images"): a file defect, not incompleteness. Reused and already-left-out records are untouched.
 */
export function applyImageDefects(records: ImportTaxonomyRecord[], files: ReadonlySet<string>, defects: ReadonlyMap<string, ImportReason["code"]>): ImportTaxonomyRecord[] {
  return records.map((record) => {
    if (record.outcome !== "create" || !record.image) return record;
    const file = record.image.file;
    const code = !isValidImportPath(file) ? "image_path_invalid" : !files.has(file) ? "image_file_missing" : defects.get(file);
    if (!code) return record;
    return { ...record, outcome: "left_out", image: null, reasons: [reason(code, `${record.path}.image.file`)] };
  });
}
