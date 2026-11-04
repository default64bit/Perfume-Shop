import { z } from "zod";
import { requiredOrInvalid, typeError } from "./issue-messages";
import { PERFUME_GENDERS, PERFUME_TEMPERATURES, type PROMOTION_TARGET_KINDS } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";
import { ownerImageShape, withOwnerImageRule } from "./owner-image";
import { PROMOTION_STATUSES, type PromotionStatus } from "../utils/promotion-status";

export const PROMOTION_TITLE_MAX = 60;
export const PROMOTION_SUBTITLE_MAX = 120;
export const PROMOTION_TARGET_MAX = 50;
export const PROMOTION_PERCENTAGE_MIN = 1;
export const PROMOTION_PERCENTAGE_MAX = 99;

const instant = z.string(requiredOrInvalid).datetime({ offset: true, message: "invalid" });
const title = z
  .string(requiredOrInvalid)
  .trim()
  .min(1, "required")
  .max(PROMOTION_TITLE_MAX, "too_long");
const subtitle = z
  .string(typeError({ invalid: "invalid" }))
  .trim()
  .max(PROMOTION_SUBTITLE_MAX, "too_long")
  .optional()
  .default("");
const idList = z.array(z.string().uuid("invalid")).min(1, "required").max(PROMOTION_TARGET_MAX, "too_many");

/** One target kind. All products carries no values. Ids are 1 to 50. Gender and temperature are exactly one. */
export const promotionTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }).strict(),
  z.object({ kind: z.literal("perfume"), ids: idList }).strict(),
  z.object({ kind: z.literal("brand"), ids: idList }).strict(),
  z.object({ kind: z.literal("note"), ids: idList }).strict(),
  z.object({ kind: z.literal("occasion"), ids: idList }).strict(),
  z.object({ kind: z.literal("gender"), value: z.enum(PERFUME_GENDERS) }).strict(),
  z.object({ kind: z.literal("temperature"), value: z.enum(PERFUME_TEMPERATURES) }).strict(),
]);
export type PromotionTarget = z.output<typeof promotionTargetSchema>;
export type PromotionTargetKind = (typeof PROMOTION_TARGET_KINDS)[number];

const promotionFields = {
  titleFa: title,
  titleEn: title,
  subtitleFa: subtitle,
  subtitleEn: subtitle,
  percentage: z
    .number(requiredOrInvalid)
    .int("invalid")
    .min(PROMOTION_PERCENTAGE_MIN, "out_of_range")
    .max(PROMOTION_PERCENTAGE_MAX, "out_of_range"),
  startsAt: instant,
  endsAt: instant,
  enabled: z.boolean(typeError({ invalid: "invalid" })),
  showInMarquee: z.boolean(typeError({ invalid: "invalid" })).default(false),
  showAsBanner: z.boolean(typeError({ invalid: "invalid" })).default(false),
  target: promotionTargetSchema.default({ kind: "all" }),
  ...ownerImageShape,
};

/** The rules both writes share: the window runs forward and the two subtitles are both filled or both empty. */
function windowAndSubtitleRules(value: { startsAt: string; endsAt: string; subtitleFa: string; subtitleEn: string }, ctx: z.RefinementCtx) {
  if (new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "window_order" });
  const fa = value.subtitleFa.trim();
  const en = value.subtitleEn.trim();
  if ((fa.length === 0) !== (en.length === 0)) ctx.addIssue({ code: "custom", path: ["subtitleEn"], message: "subtitle_pair" });
}

/** `POST`: one Promotion. Enabled defaults to on, the Offers switches to off, and the target to all products. */
export const promotionCreateSchema = withOwnerImageRule(z.object({ ...promotionFields, enabled: promotionFields.enabled.default(true) })).superRefine(windowAndSubtitleRules);

/** `PUT`: the whole Promotion again, with the update timestamp the dialog opened with (a mismatch is `409 stale_version`). */
export const promotionSaveSchema = withOwnerImageRule(z.object({ ...promotionFields, expectedUpdatedAt: instant })).superRefine(windowAndSubtitleRules);

/** `POST .../enable` and `.../disable`: the update timestamp the row was loaded at. */
export const promotionStateBodySchema = z.object({ expectedUpdatedAt: instant });

/** `POST /preview-matches`: a target, and nothing else. It does not save. */
export const promotionPreviewSchema = z.object({ target: promotionTargetSchema });

/** `GET` list: the shared `q` and `page`, plus the derived-status filter. */
export const promotionListQuerySchema = adminListQuerySchema.extend({ status: z.enum(PROMOTION_STATUSES).optional() });

export type PromotionCreateBody = z.output<typeof promotionCreateSchema>;
export type PromotionSaveBody = z.output<typeof promotionSaveSchema>;
/** What the admin client sends; the server works on the parsed `...Body` types. */
export type PromotionCreateRequest = z.input<typeof promotionCreateSchema>;
export type PromotionSaveRequest = z.input<typeof promotionSaveSchema>;
export type PromotionPreviewBody = z.output<typeof promotionPreviewSchema>;
export type PromotionListQuery = z.output<typeof promotionListQuerySchema>;

export interface PromotionTargetSummary {
  kind: PromotionTargetKind;
  /** How many values. All products is 0. */
  count: number;
  /** The single gender or temperature value; null for every other kind. */
  value: string | null;
}

export interface AdminPromotionRow {
  id: string;
  title: { fa: string; en: string };
  percentage: number;
  startsAt: string;
  endsAt: string;
  enabled: boolean;
  target: PromotionTargetSummary;
  status: PromotionStatus;
  /** True once an order line references it: the row menu then offers no Delete. */
  usedByOrders: boolean;
  updatedAt: string;
}

/** A Promotion's image as the admin API returns it (the public URL, never a storage key). */
export interface PromotionImage {
  mediaObjectId: string;
  url: string;
  width: number;
  height: number;
  altFa: string;
  altEn: string;
}

/** A list row: the row plus its image, which the card view shows. */
export interface AdminPromotionListItem extends AdminPromotionRow {
  image: PromotionImage | null;
}

export interface AdminPromotionList {
  items: AdminPromotionListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** One chosen value as the edit dialog shows it: both names, whether a perfume is archived, and a picture when it has one. */
export interface AdminPromotionChoice {
  id: string;
  fa: string;
  en: string;
  archived: boolean;
  imageUrl: string | null;
}

/** One Promotion with everything the dialog edits. `choices` are the chosen perfumes, brands, notes or occasions; gender and temperature carry their value in `target.value`. */
export interface AdminPromotionDetail extends AdminPromotionRow {
  subtitle: { fa: string; en: string };
  showInMarquee: boolean;
  showAsBanner: boolean;
  image: PromotionImage | null;
  choices: AdminPromotionChoice[];
}
