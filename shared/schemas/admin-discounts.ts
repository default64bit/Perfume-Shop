import { z } from "zod";
import { requiredOrInvalid, typeError } from "./issue-messages";
import { adminListQuerySchema } from "./admin-list";
import { DISCOUNT_STATUSES, type DiscountStatus } from "../utils/discount-status";

// Shared by the discounts API (Zod at the boundary) and the Discounts page (admin-discounts spec).

export const DISCOUNT_CODE_MIN = 3;
export const DISCOUNT_CODE_MAX = 32;
export const DISCOUNT_PERCENTAGE_MIN = 1;
export const DISCOUNT_PERCENTAGE_MAX = 99;

const instant = z.string(requiredOrInvalid).datetime({ offset: true, message: "invalid" });
const optionalPositiveInt = z
  // Zod 4's `.int()` fails the number branch outright, so the union itself names a non-integer number `invalid`.
  .union([z.number(typeError({ invalid: "invalid" })).int("invalid").positive("out_of_range"), z.null()], { error: (issue) => (typeof issue.input === "number" ? "invalid" : undefined) })
  .optional()
  .transform((value) => value ?? null);

/** The editable fields of a code: create body, and the body of a save (plus its version). */
const discountFields = {
  code: z
    .string(requiredOrInvalid)
    .trim()
    .min(DISCOUNT_CODE_MIN, "too_short")
    .max(DISCOUNT_CODE_MAX, "too_long")
    .regex(/^[A-Za-z0-9_-]+$/, "invalid"),
  percentage: z
    .number(requiredOrInvalid)
    .int("invalid")
    .min(DISCOUNT_PERCENTAGE_MIN, "out_of_range")
    .max(DISCOUNT_PERCENTAGE_MAX, "out_of_range"),
  startsAt: instant,
  endsAt: instant,
  minSubtotalToman: optionalPositiveInt,
  maxRedemptions: optionalPositiveInt,
  enabled: z.boolean(typeError({ invalid: "invalid" })),
};

/** The window must run forward: the end after the start (reported on the end field). */
function withWindowRule<Out extends { startsAt: string; endsAt: string }, In>(schema: z.ZodType<Out, In>) {
  return schema.superRefine((value, ctx) => {
    if (new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "window_order" });
  });
}

/** `POST`: Enabled defaults to on. */
export const discountCreateSchema = withWindowRule(z.object({ ...discountFields, enabled: discountFields.enabled.default(true) }));
const version = z.string(requiredOrInvalid).datetime({ offset: true, message: "invalid" });
/** `PUT`: the whole code plus the version it was loaded at (`409 stale_version` when it moved on). */
export const discountSaveSchema = withWindowRule(z.object({ ...discountFields, expectedUpdatedAt: version }));
/** `POST …/enable | disable`. */
export const discountStateBodySchema = z.object({ expectedUpdatedAt: version });
/** `DELETE`: the version rides in the query string. */
export const discountDeleteQuerySchema = z.object({ expectedUpdatedAt: version });

/** `GET` list: the shared `q` and `page`, plus the status filter. */
export const discountListQuerySchema = adminListQuerySchema.extend({ status: z.enum(DISCOUNT_STATUSES).optional() });

export type DiscountCreateBody = z.output<typeof discountCreateSchema>;
export type DiscountSaveBody = z.output<typeof discountSaveSchema>;
export type DiscountStateBody = z.output<typeof discountStateBodySchema>;
export type DiscountDeleteQuery = z.output<typeof discountDeleteQuerySchema>;
export type DiscountListQuery = z.output<typeof discountListQuerySchema>;

export interface AdminDiscountRow {
  id: string;
  code: string;
  percentage: number;
  startsAt: string;
  endsAt: string;
  enabled: boolean;
  minSubtotalToman: number | null;
  maxRedemptions: number | null;
  /** Counts only: paid redemptions, pending reservations, and what is left under the limit (null with no limit). */
  usage: { paid: number; pending: number; remaining: number | null };
  status: DiscountStatus;
  /** Has at least one reservation of any status: its code text and percentage are locked. */
  used: boolean;
  updatedAt: string;
}

export interface AdminDiscountList {
  items: AdminDiscountRow[];
  total: number;
  page: number;
  pageSize: number;
}

export type { DiscountStatus };
