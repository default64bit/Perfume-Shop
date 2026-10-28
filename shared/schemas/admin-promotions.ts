import { z } from "zod";
import { PERFUME_GENDERS, PERFUME_TEMPERATURES, type PROMOTION_TARGET_KINDS } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";
import { ownerImageShape, withOwnerImageRule } from "./owner-image";
import { PROMOTION_STATUSES, type PromotionStatus } from "../utils/promotion-status";

export const PROMOTION_TITLE_MAX = 60;
export const PROMOTION_SUBTITLE_MAX = 120;
export const PROMOTION_TARGET_MAX = 50;
export const PROMOTION_PERCENTAGE_MIN = 1;
export const PROMOTION_PERCENTAGE_MAX = 99;

const instant = z.string({ required_error: "required", invalid_type_error: "invalid" }).datetime({ offset: true, message: "invalid" });
const title = z
  .string({ required_error: "required", invalid_type_error: "invalid" })
  .trim()
  .min(1, "required")
  .max(PROMOTION_TITLE_MAX, "too_long");
const subtitle = z
  .string({ invalid_type_error: "invalid" })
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
    .number({ required_error: "required", invalid_type_error: "invalid" })
    .int("invalid")
    .min(PROMOTION_PERCENTAGE_MIN, "out_of_range")
    .max(PROMOTION_PERCENTAGE_MAX, "out_of_range"),
  startsAt: instant,
  endsAt: instant,
  enabled: z.boolean({ invalid_type_error: "invalid" }),
  showInMarquee: z.boolean({ invalid_type_error: "invalid" }).default(false),
  showAsBanner: z.boolean({ invalid_type_error: "invalid" }).default(false),
  target: promotionTargetSchema.default({ kind: "all" }),
  ...ownerImageShape,
};

/** `POST`: one Promotion. Enabled defaults to on, the Offers switches to off, and the target to all products. */
export const promotionCreateSchema = withOwnerImageRule(z.object({ ...promotionFields, enabled: promotionFields.enabled.default(true) })).superRefine((value, ctx) => {
  if (new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endsAt"], message: "window_order" });
  const fa = value.subtitleFa.trim();
  const en = value.subtitleEn.trim();
  if ((fa.length === 0) !== (en.length === 0)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["subtitleEn"], message: "subtitle_pair" });
});

/** `POST /preview-matches`: a target, and nothing else. It does not save. */
export const promotionPreviewSchema = z.object({ target: promotionTargetSchema });

/** `GET` list: the shared `q` and `page`, plus the derived-status filter. */
export const promotionListQuerySchema = adminListQuerySchema.extend({ status: z.enum(PROMOTION_STATUSES).optional() });

export type PromotionCreateBody = z.output<typeof promotionCreateSchema>;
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
  updatedAt: string;
}

export interface AdminPromotionList {
  items: AdminPromotionRow[];
  total: number;
  page: number;
  pageSize: number;
}
