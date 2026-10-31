import type { Db, Tx } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminProductDocument, AdminProductList, AdminProductRow, ProductAvailabilityBody, ProductDocument, ProductStateBody, ProductListQuery, ProductSaveBody } from "../../shared/schemas/admin-products";
import { evaluatePublicationReadiness, PRODUCT_SECTIONS, type ProductSection } from "../../shared/utils/publication-readiness";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import { slugFromName } from "../../shared/utils/slug";
import * as documents from "../repositories/admin-product-document.repository";
import * as repository from "../repositories/admin-products.repository";
import { findMedia } from "../repositories/media.repository";
import { rebuildPerfumeSearchText } from "../repositories/perfume-search.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, forbiddenSection, invalidTransition, publicationInvalid, slugTaken, staleVersion, validationFailed } from "../utils/domain-errors";
import type { ObjectStorage } from "../utils/object-storage";
import { publicMediaUrl } from "../utils/media-url";
import { auditedIn, auditedTransaction, type AuditContext } from "./admin-audit.service";
import { discardStagingCopy, previewUrlOf, promoteStagedMedia, resolveStagedMedia, type Promotion } from "./admin-media.service";
import type { AdminActor } from "./authorization";

export interface ProductDeps {
  db: Db;
  /** The public media origin, to turn an object key into the image URL. */
  mediaBaseUrl?: string;
  /** Needed only to promote an image attached to an already published perfume. */
  storage?: ObjectStorage;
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


// ---------------------------------------------------------------------------------------------
// The product document: read, create and save (admin-products spec). Prices and images are part of
// the document, with a section and a permission each.
// ---------------------------------------------------------------------------------------------

const notFound = () => new DomainError(404, "Not Found", "not_found");

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

type Comparable = Pick<
  AdminProductDocument,
  "nameFa" | "nameEn" | "descriptionFa" | "descriptionEn" | "slug" | "brandId" | "noteIds" | "occasionIds" | "gender" | "temperature" | "detailRows" | "prices" | "images" | "primaryMediaObjectId"
>;

const blank = (value: string | null | undefined) => value ?? null;
const sorted = (ids: readonly string[]) => [...ids].sort();
const EMPTY_DOCUMENT: Comparable = {
  nameFa: null, nameEn: null, descriptionFa: null, descriptionEn: null, slug: null, brandId: null, noteIds: [], occasionIds: [], gender: null, temperature: null,
  detailRows: [], prices: {}, images: [], primaryMediaObjectId: null,
};

/** Which sections differ between the stored document and the incoming one (in the order of the page's tabs). */
function changedSections(stored: Comparable, incoming: ProductDocument): ProductSection[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const changed = new Set<ProductSection>();
  if (
    blank(stored.nameFa) !== blank(incoming.nameFa) ||
    blank(stored.nameEn) !== blank(incoming.nameEn) ||
    blank(stored.descriptionFa) !== blank(incoming.descriptionFa) ||
    blank(stored.descriptionEn) !== blank(incoming.descriptionEn) ||
    blank(stored.slug) !== blank(incoming.slug)
  ) changed.add("basics");
  if (
    blank(stored.brandId) !== blank(incoming.brandId) ||
    !same(sorted(stored.noteIds), sorted(incoming.noteIds)) ||
    !same(sorted(stored.occasionIds), sorted(incoming.occasionIds)) ||
    blank(stored.gender) !== blank(incoming.gender) ||
    blank(stored.temperature) !== blank(incoming.temperature)
  ) changed.add("classification");
  if (!same(stored.detailRows, incoming.detailRows)) changed.add("details");
  if (!same(Object.entries(stored.prices).sort(), Object.entries(incoming.prices).sort())) changed.add("prices");
  const images = (doc: Comparable | ProductDocument) => doc.images.map((image) => [image.mediaObjectId, blank(image.altFa), blank(image.altEn)]);
  // No chosen primary means the first image is primary, so both spell the same state.
  const primary = (doc: Comparable | ProductDocument) => doc.primaryMediaObjectId ?? doc.images[0]?.mediaObjectId ?? null;
  if (!same(images(stored), images(incoming)) || primary(stored) !== primary(incoming)) changed.add("images");
  return PRODUCT_SECTIONS.filter((section) => changed.has(section));
}

/** The permission each section needs: the form sections by create/edit, prices and images by their own keys. */
function permissionFor(section: ProductSection, mode: "create" | "update") {
  if (section === "prices") return "manage-product-prices" as const;
  if (section === "images") return "manage-product-images" as const;
  return mode === "create" ? ("create-products" as const) : ("edit-products" as const);
}

/** Throws `403 forbidden_section` naming every changed section the actor may not change; nothing is saved. */
function assertMaySave(actor: AdminActor, sections: ProductSection[], mode: "create" | "update") {
  const denied = sections.filter((section) => !actor.has(permissionFor(section, mode)));
  if (denied.length > 0) throw forbiddenSection(denied);
}

/** The sections this admin may change on an existing perfume. */
function editableSections(actor: AdminActor): ProductSection[] {
  return PRODUCT_SECTIONS.filter((section) => actor.has(permissionFor(section, "update")));
}

async function buildDocument(db: Db | Tx, record: documents.PerfumeRecord, actor: AdminActor, mediaBaseUrl: string): Promise<AdminProductDocument> {
  const [brand, notes, occasions, detailRows, prices, images, enabledSizes] = await Promise.all([
    documents.loadBrand(db, record.brandId),
    documents.loadNotes(db, record.id),
    documents.loadOccasions(db, record.id),
    documents.loadDetailRows(db, record.id),
    documents.loadPrices(db, record.id),
    documents.loadImages(db, record.id),
    documents.loadEnabledSizes(db),
  ]);
  const imageList = images.map((image) => ({
    mediaObjectId: image.mediaObjectId,
    altFa: image.altFa,
    altEn: image.altEn,
    previewUrl: image.bucket === "public" ? publicMediaUrl(mediaBaseUrl, image.objectKey) : previewUrlOf(image.mediaObjectId),
    width: image.width,
    height: image.height,
  }));
  const document = {
    id: record.id,
    nameFa: record.nameFa,
    nameEn: record.nameEn,
    descriptionFa: record.descriptionFa,
    descriptionEn: record.descriptionEn,
    slug: record.slug,
    brandId: record.brandId,
    noteIds: notes.map((note) => note.id),
    occasionIds: occasions.map((occasion) => occasion.id),
    gender: record.gender,
    temperature: record.temperature,
    detailRows,
    prices,
    images: imageList,
    primaryMediaObjectId: images.find((image) => image.isPrimary)?.mediaObjectId ?? null,
    status: record.status,
    availability: record.availability,
    updatedAt: record.updatedAt.toISOString(),
    brand,
    notes,
    occasions,
    enabledSizes,
  };
  const readiness = evaluatePublicationReadiness(document, { enabledSizeIds: enabledSizes.map((size) => size.id) });
  return { ...document, readiness, editableSections: editableSections(actor) };
}

export async function getProductDocument({ db, mediaBaseUrl = "" }: ProductDeps, actor: AdminActor, id: string): Promise<AdminProductDocument> {
  const record = await documents.findPerfume(db, id);
  if (!record) throw notFound();
  return buildDocument(db, record, actor, mediaBaseUrl);
}

/** The classification ids that must exist; a missing one is a field error, however the form got it. */
async function assertReferencesExist(tx: Tx, incoming: ProductDocument): Promise<void> {
  const errors: Record<string, string[]> = {};
  if (incoming.brandId && !(await documents.existingIds(tx, "brands", [incoming.brandId])).has(incoming.brandId)) errors.brandId = ["not_found"];
  const notes = await documents.existingIds(tx, "scent_notes", incoming.noteIds);
  if (incoming.noteIds.some((id) => !notes.has(id))) errors.noteIds = ["not_found"];
  const occasions = await documents.existingIds(tx, "occasions", incoming.occasionIds);
  if (incoming.occasionIds.some((id) => !occasions.has(id))) errors.occasionIds = ["not_found"];
  if (Object.keys(errors).length > 0) throw validationFailed(errors);
}

/** Every priced size must exist (enabled or staged); the form only offers the enabled ones, but the server decides. */
async function assertSizesExist(tx: Tx, prices: Record<string, number>): Promise<void> {
  const ids = Object.keys(prices);
  const known = await documents.existingSizeIds(tx, ids);
  const errors = Object.fromEntries(ids.filter((id) => !known.has(id)).map((id) => [`prices.${id}`, ["not_found"]]));
  if (Object.keys(errors).length > 0) throw validationFailed(errors);
}

/** A slug free for this perfume: the base, then `-2`, `-3`, ... (a generated slug never fails on a collision). */
async function uniqueGeneratedSlug(tx: Tx, base: string, perfumeId: string | undefined): Promise<string | null> {
  if (!base) return null;
  const candidates = [base, ...Array.from({ length: 50 }, (_, i) => `${base}-${i + 2}`.slice(0, 120))];
  const used = await documents.slugsInUse(tx, candidates);
  return candidates.find((candidate) => {
    const owner = used.get(candidate);
    return !owner || (owner.perfumeId === perfumeId && owner.isCurrent);
  }) ?? null;
}

/** The slug this save should leave the perfume with: the given one (checked), else generated from the English name, else none. */
async function resolveSlug(tx: Tx, incoming: ProductDocument, record: documents.PerfumeRecord | undefined): Promise<string | null> {
  const wanted = incoming.slug ?? null;
  if (wanted) {
    if (wanted === record?.slug) return wanted;
    if ((await documents.slugsInUse(tx, [wanted])).has(wanted)) throw slugTaken();
    return wanted;
  }
  // Once published, a perfume keeps a slug (its public address).
  if (record?.publishedAt) throw validationFailed({ slug: ["required"] });
  return uniqueGeneratedSlug(tx, incoming.nameEn ? slugFromName(incoming.nameEn) : "", record?.id);
}

/** Moves the perfume to `next` slug: history is kept only once it has been published, else the old slug is released. */
async function applySlug(tx: Tx, record: { id: string; slug: string | null; publishedAt: Date | null }, next: string | null): Promise<void> {
  if (next === record.slug) return;
  if (next) {
    if (record.slug) await documents.markSlugsNotCurrent(tx, record.id);
    await documents.insertSlug(tx, record.id, next);
    await documents.setPerfumeSlug(tx, record.id, next);
    if (record.slug && !record.publishedAt) await documents.deleteSlug(tx, record.id, record.slug);
  } else {
    await documents.setPerfumeSlug(tx, record.id, null);
    if (record.slug) await documents.deleteSlug(tx, record.id, record.slug);
  }
}

const fieldsOf = (input: ProductDocument): documents.PerfumeFields => ({
  nameFa: blank(input.nameFa),
  nameEn: blank(input.nameEn),
  descriptionFa: blank(input.descriptionFa),
  descriptionEn: blank(input.descriptionEn),
  brandId: blank(input.brandId),
  gender: input.gender ?? null,
  temperature: input.temperature ?? null,
});

/**
 * Replaces the perfume's images with the given list (admin-media and admin-products specs): each must
 * be this admin's staged product upload, or already this perfume's image. A draft's images stay in the
 * private bucket (previewed by the admin file endpoint); on a published perfume a newly attached upload
 * is promoted to the public bucket (the caller deletes the staging copy after the commit). Positions
 * follow the given order and exactly one image is primary: the chosen one, else the first.
 */
async function applyImages(
  tx: Tx,
  deps: ProductDeps,
  actorUserId: string,
  record: { id: string; status: "draft" | "published" | "archived" },
  input: ProductDocument,
): Promise<Promotion[]> {
  const promotions: Promotion[] = [];
  const rows: documents.ImageRow[] = [];
  for (const [position, image] of input.images.entries()) {
    const media = await resolveStagedMedia(tx, { mediaObjectId: image.mediaObjectId, purpose: "product", actorUserId, owner: { kind: "perfume", id: record.id } });
    if (!media.attached && record.status === "published") {
      if (!deps.storage) throw new Error("an object store is required to attach an image to a published product");
      promotions.push(await promoteStagedMedia(tx, deps.storage, media));
    }
    rows.push({ mediaObjectId: media.id, altFa: blank(image.altFa), altEn: blank(image.altEn), position, isPrimary: false });
  }
  const primary = input.primaryMediaObjectId ?? rows[0]?.mediaObjectId;
  for (const row of rows) row.isPrimary = row.mediaObjectId === primary;
  await documents.replaceImages(tx, record.id, rows);
  return promotions;
}

/** Writes the child rows and the search text for the sections that changed. */
async function writeChildren(tx: Tx, id: string, input: ProductDocument, changed: ProductSection[]): Promise<void> {
  if (changed.includes("classification")) {
    await documents.replaceNotes(tx, id, input.noteIds);
    await documents.replaceOccasions(tx, id, input.occasionIds);
  }
  if (changed.includes("details")) await documents.replaceDetailRows(tx, id, input.detailRows);
  if (changed.includes("prices")) {
    await assertSizesExist(tx, input.prices);
    await documents.replacePrices(tx, id, input.prices);
  }
  await rebuildPerfumeSearchText(tx, [id]);
}

/**
 * Creates a draft perfume inside a transaction the caller owns and writes `product.create` in it; section permissions
 * are the caller's to check. After the commit the caller deletes the private staging copies of the returned
 * promotions (`discardPromotions`); after a rollback it discards nothing.
 */
export async function createProductIn(tx: Tx, deps: ProductDeps, context: AuditContext, input: ProductDocument): Promise<{ id: string; promotions: Promotion[] }> {
  const changed = changedSections(EMPTY_DOCUMENT, input);
  let promotions: Promotion[] = [];
  try {
    const id = await auditedIn(tx, context, async () => {
      await assertReferencesExist(tx, input);
      const slug = await resolveSlug(tx, input, undefined);
      const perfumeId = await documents.insertPerfume(tx, fieldsOf(input));
      await applySlug(tx, { id: perfumeId, slug: null, publishedAt: null }, slug);
      await writeChildren(tx, perfumeId, input, changed.length ? changed : ["basics"]);
      if (changed.includes("images")) promotions = await applyImages(tx, deps, context.actorUserId, { id: perfumeId, status: "draft" }, input);
      return {
        result: perfumeId,
        audit: {
          action: "product.create",
          entityType: "perfume",
          entityId: perfumeId,
          changeSummary: { sections: changed, status: "draft", slug, ...(input.brandId ? { brandId: input.brandId } : {}), ...(input.gender ? { gender: input.gender } : {}), ...(input.temperature ? { temperature: input.temperature } : {}) },
        },
      };
    });
    return { id, promotions };
  } catch (error) {
    if (pgCode(error) === "23505") throw slugTaken();
    throw error;
  }
}

/** Deletes the private staging copies of images promoted in a transaction that has now committed. */
export async function discardPromotions(deps: Pick<ProductDeps, "storage">, promotions: Promotion[]): Promise<void> {
  await Promise.all(promotions.map((promotion) => (deps.storage ? discardStagingCopy(deps.storage, promotion) : undefined)));
}

export async function createProduct(deps: ProductDeps, actor: AdminActor, context: AuditContext, input: ProductDocument): Promise<AdminProductDocument> {
  assertMaySave(actor, changedSections(EMPTY_DOCUMENT, input), "create");
  const { id, promotions } = await deps.db.transaction((tx) => createProductIn(tx, deps, context, input));
  await discardPromotions(deps, promotions);
  return getProductDocument(deps, actor, id);
}

export async function updateProduct(deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductSaveBody): Promise<AdminProductDocument> {
  let promotions: Promotion[] = [];
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const record = await documents.findPerfumeLocked(tx, id);
      if (!record) throw notFound();
      const mediaBaseUrl = deps.mediaBaseUrl ?? "";
      const stored = await buildDocument(tx, record, actor, mediaBaseUrl);
      if (new Date(input.expectedUpdatedAt).getTime() !== record.updatedAt.getTime()) throw staleVersion(stored as unknown as Record<string, unknown>);

      const changed = changedSections(stored, input);
      assertMaySave(actor, changed, "update");
      if (changed.length === 0) return { result: undefined, audit: null };
      // A published perfume must keep a price for every enabled size: take the sizes shared before the writes and the final check.
      if (record.status === "published") await documents.lockBottleSizesShared(tx);

      if (changed.includes("classification")) await assertReferencesExist(tx, input);
      const slug = changed.includes("basics") ? await resolveSlug(tx, input, record) : record.slug;
      await documents.updatePerfume(tx, id, fieldsOf(input), new Date());
      await applySlug(tx, record, slug);
      await writeChildren(tx, id, input, changed);
      if (changed.includes("images")) promotions = await applyImages(tx, deps, context.actorUserId, record, input);

      // A published perfume must stay complete: the full publication rules run on the result.
      if (record.status === "published") {
        const after = await buildDocument(tx, (await documents.findPerfume(tx, id))!, actor, mediaBaseUrl);
        if (!after.readiness.ready) throw publicationInvalid(after.readiness.missing, after.readiness.fieldErrors);
      }

      const summary: Record<string, unknown> = { sections: changed };
      if (slug !== record.slug) summary.slug = { from: record.slug, to: slug };
      if (changed.includes("prices")) {
        const priceChanges: Record<string, { from: number | null; to: number | null }> = {};
        for (const sizeId of new Set([...Object.keys(stored.prices), ...Object.keys(input.prices)])) {
          const from = stored.prices[sizeId] ?? null;
          const to = input.prices[sizeId] ?? null;
          if (from !== to) priceChanges[sizeId] = { from, to };
        }
        summary.prices = priceChanges;
      }
      if (blank(input.brandId) !== record.brandId) summary.brandId = { from: record.brandId, to: blank(input.brandId) };
      if ((input.gender ?? null) !== record.gender) summary.gender = { from: record.gender, to: input.gender ?? null };
      if ((input.temperature ?? null) !== record.temperature) summary.temperature = { from: record.temperature, to: input.temperature ?? null };
      return { result: undefined, audit: { action: "product.update", entityType: "perfume", entityId: id, changeSummary: summary } };
    });
    await Promise.all(promotions.map((promotion) => (deps.storage ? discardStagingCopy(deps.storage, promotion) : undefined)));
  } catch (error) {
    if (pgCode(error) === "23505") throw slugTaken();
    throw error;
  }
  return getProductDocument(deps, actor, id);
}

// ---------------------------------------------------------------------------------------------
// Lifecycle: publish, archive, restore and availability (admin-products spec, "Lifecycle"). Each is
// one transaction with its audit event, checks the document version, and allows only its transition.
// ---------------------------------------------------------------------------------------------

/**
 * Locks the perfume and checks the version the admin saw. A mismatch is `409 stale_version`
 * carrying the current document, so the page can offer to load it.
 */
async function lockedForTransition(tx: Tx, deps: ProductDeps, actor: AdminActor, id: string, expectedUpdatedAt: string) {
  const record = await documents.findPerfumeLocked(tx, id);
  if (!record) throw notFound();
  if (new Date(expectedUpdatedAt).getTime() !== record.updatedAt.getTime()) {
    throw staleVersion((await buildDocument(tx, record, actor, deps.mediaBaseUrl ?? "")) as unknown as Record<string, unknown>);
  }
  return record;
}

type Status = documents.PerfumeRecord["status"];

type TransitionRule = { action: string; from: readonly Status[]; to: Status; before?: (tx: Tx, record: documents.PerfumeRecord) => Promise<Promotion[]> };

/**
 * Runs one status change inside a transaction the caller owns: allowed only from `from`, audited as `action` in `tx`.
 * Returns the promotions made on the way (a publish copies private images to the public bucket); the caller deletes
 * their staging copies with `discardPromotions` once its transaction commits.
 */
async function transitionIn(tx: Tx, deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductStateBody, rule: TransitionRule): Promise<Promotion[]> {
  let promotions: Promotion[] = [];
  await auditedIn(tx, context, async () => {
    const record = await lockedForTransition(tx, deps, actor, id, input.expectedUpdatedAt);
    if (!rule.from.includes(record.status)) throw invalidTransition();
    if (rule.before) promotions = await rule.before(tx, record);
    const now = new Date();
    // The first publication time is kept for good, so a restored and republished perfume keeps its place in "newest".
    await documents.setStatus(tx, id, rule.to, now, rule.to === "published" && !record.publishedAt ? now : undefined);
    return { result: undefined, audit: { action: rule.action, entityType: "perfume", entityId: id, changeSummary: { status: { from: record.status, to: rule.to } } } };
  });
  return promotions;
}

/** Runs one status change in its own transaction, then returns the document. */
async function transition(deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductStateBody, rule: TransitionRule): Promise<AdminProductDocument> {
  const promotions = await deps.db.transaction((tx) => transitionIn(tx, deps, actor, context, id, input, rule));
  await discardPromotions(deps, promotions);
  return getProductDocument(deps, actor, id);
}

/**
 * The full publication rules run on the stored document; any miss is `422 publication_invalid` and
 * nothing changes. A draft's images are still private, so they are copied to the public bucket in the
 * same transaction (the staging copies are deleted after the commit).
 */
async function promoteDraftImages(tx: Tx, deps: ProductDeps, actor: AdminActor, record: documents.PerfumeRecord): Promise<Promotion[]> {
  // Before the readiness check reads the enabled sizes (see `lockBottleSizesShared`).
  await documents.lockBottleSizesShared(tx);
  const stored = await buildDocument(tx, record, actor, deps.mediaBaseUrl ?? "");
  if (!stored.readiness.ready) throw publicationInvalid(stored.readiness.missing, stored.readiness.fieldErrors);
  const promotions: Promotion[] = [];
  for (const image of await documents.loadImages(tx, record.id)) {
    if (image.bucket !== "private") continue;
    if (!deps.storage) throw new Error("an object store is required to publish a product with private images");
    const media = await findMedia(tx, image.mediaObjectId);
    if (media) promotions.push(await promoteStagedMedia(tx, deps.storage, { ...media, attached: true }));
  }
  return promotions;
}

const publishRule = (deps: ProductDeps, actor: AdminActor): TransitionRule => ({ action: "product.publish", from: ["draft"], to: "published", before: (tx, record) => promoteDraftImages(tx, deps, actor, record) });

/** The publish transition inside a caller-owned transaction (see `transitionIn`): readiness is re-checked in `tx`. */
export const publishProductIn = (tx: Tx, deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductStateBody) => transitionIn(tx, deps, actor, context, id, input, publishRule(deps, actor));

export const publishProduct = (deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductStateBody) => transition(deps, actor, context, id, input, publishRule(deps, actor));

export const archiveProduct = (deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductStateBody) =>
  transition(deps, actor, context, id, input, { action: "product.archive", from: ["draft", "published"], to: "archived" });

export const restoreProduct = (deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductStateBody) =>
  transition(deps, actor, context, id, input, { action: "product.restore", from: ["archived"], to: "draft" });

/** Marks a published perfume available or unavailable (a catalog flag only; no stock is involved). Setting the current value changes nothing. */
export async function setProductAvailability(deps: ProductDeps, actor: AdminActor, context: AuditContext, id: string, input: ProductAvailabilityBody): Promise<AdminProductDocument> {
  await auditedTransaction(deps.db, context, async (tx) => {
    const record = await lockedForTransition(tx, deps, actor, id, input.expectedUpdatedAt);
    if (record.status !== "published") throw invalidTransition();
    const next = input.available ? "available" : "unavailable";
    if (next === record.availability) return { result: undefined, audit: null };
    await documents.setAvailability(tx, id, next, new Date());
    return { result: undefined, audit: { action: "product.availability", entityType: "perfume", entityId: id, changeSummary: { availability: { from: record.availability, to: next } } } };
  });
  return getProductDocument(deps, actor, id);
}

/** The enabled bottle sizes, for the product form's Prices tab on a new product (which has no document yet). */
export async function enabledSizeOptions({ db }: { db: Db }): Promise<{ items: { id: string; sizeMl: number }[] }> {
  return { items: await documents.loadEnabledSizes(db) };
}
