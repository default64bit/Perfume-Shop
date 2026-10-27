import { z } from "zod";
import { adminListQuerySchema } from "./admin-list";
import { PROMOTION_STATUSES, type PromotionStatus } from "../utils/promotion-status";

export const PROMOTION_TITLE_MAX = 60;
export const PROMOTION_PERCENTAGE_MIN = 1;
export const PROMOTION_PERCENTAGE_MAX = 99;

const instant = z.string({ required_error: "required", invalid_type_error: "invalid" }).datetime({ offset: true, message: "invalid" });
const title = z
  .string({ required_error: "required", invalid_type_error: "invalid" })
  .trim()
  .min(1, "required")
  .max(PROMOTION_TITLE_MAX, "too_long");

const promotionFields = {
  titleFa: title,
  titleEn: title,
  percentage: z
    .number({ required_error: "required", invalid_type_error: "invalid" })
    .int("invalid")
    .min(PROMOTION_PERCENTAGE_MIN, "out_of_range")
    .max(PROMOTION_PERCENTAGE_MAX, "out_of_range"),
  startsAt: instant,
  endsAt: instant,
  enabled: z.boolean({ invalid_type_error: "invalid" }),
};

function withWindowRule<Out extends { startsAt: string; endsAt: string }, In>(schema: z.ZodType<Out, z.ZodTypeDef, In>) {
  return schema.superRefine((value, ctx) => {
    if (new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endsAt"], message: "window_order" });
  });
}

/** `POST`: an all-products Promotion. Enabled defaults to on. */
export const promotionCreateSchema = withWindowRule(z.object({ ...promotionFields, enabled: promotionFields.enabled.default(true) }));

/** `GET` list: the shared `q` and `page`, plus the derived-status filter. */
export const promotionListQuerySchema = adminListQuerySchema.extend({ status: z.enum(PROMOTION_STATUSES).optional() });

export type PromotionCreateBody = z.output<typeof promotionCreateSchema>;
export type PromotionListQuery = z.output<typeof promotionListQuerySchema>;

export interface AdminPromotionRow {
  id: string;
  title: { fa: string; en: string };
  percentage: number;
  startsAt: string;
  endsAt: string;
  enabled: boolean;
  /** This ticket creates only all-products Promotions. */
  target: "all";
  status: PromotionStatus;
  updatedAt: string;
}

export interface AdminPromotionList {
  items: AdminPromotionRow[];
  total: number;
  page: number;
  pageSize: number;
}
