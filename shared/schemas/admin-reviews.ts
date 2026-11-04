import { z } from "zod";
import { requiredOrInvalid } from "./issue-messages";
import { REVIEW_STATUSES } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";

// Shared by the admin reviews API (Zod at the boundary) and the Reviews page (admin-reviews spec).

export type AdminReviewStatus = (typeof REVIEW_STATUSES)[number];

/**
 * `GET /api/v1/admin/reviews`: the tab (`status`, default `pending`), the one search box `q` (an
 * author's phone, or a perfume name), the optional `ranking` filter (1 to 5) and the page.
 */
export const adminReviewListQuerySchema = adminListQuerySchema.extend({
  status: z.enum(REVIEW_STATUSES).default("pending"),
  ranking: z.coerce.number().int().min(1).max(5).optional(),
});
export type AdminReviewListQuery = z.output<typeof adminReviewListQuerySchema>;

export const REVIEW_REASON_MIN = 3;
export const REVIEW_REASON_MAX = 500;

/** Body of reject and hide: the admin's internal reason, trimmed plain text of 3 to 500 characters. */
export const reviewReasonBodySchema = z.object({
  reason: z
    .string(requiredOrInvalid)
    .trim()
    .min(REVIEW_REASON_MIN, "too_short")
    .max(REVIEW_REASON_MAX, "too_long"),
});
export type ReviewReasonBody = z.output<typeof reviewReasonBodySchema>;

/** One review as the moderation queue shows it (list, one review, and every mutation answer). */
export interface AdminReviewItem {
  id: string;
  status: AdminReviewStatus;
  ranking: number;
  /** The full text, line breaks kept. */
  body: string;
  /** The same Buyer-badge rule the storefront applies. */
  buyer: boolean;
  createdAt: string;
  verifiedAt: string | null;
  moderatedAt: string | null;
  moderationReason: string | null;
  perfume: { id: string; name: { fa: string | null; en: string | null }; status: "draft" | "published" | "archived" };
  author: { id: string; givenName: string | null; familyName: string | null; phoneE164: string; disabled: boolean };
  /** The admin who made the latest moderation; their name is null when their profile has none. */
  moderator: { id: string; name: string | null } | null;
  /** True when the requesting admin wrote the review, so the client offers no action on it. */
  ownReview: boolean;
}

export interface AdminReviewList {
  items: AdminReviewItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Every pending review, whatever the search or filter: the Pending tab and the nav badge show it. */
  pendingCount: number;
}
