import { z } from "zod";
import type { OrderState } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";

// Cancellation requests: the shopper's form body, the admin queue and the two decisions (orders spec
// "Cancellation before shipment"; admin-cancellation-requests spec; profile spec "Cancellation request from the dialog").

/** The stable reason codes a shopper chooses from; the labels are the same in the dialog and the queue. */
export const CANCELLATION_REASONS = ["changed_mind", "ordered_by_mistake", "delivery_too_slow", "wrong_details", "other"] as const;
export type CancellationReason = (typeof CANCELLATION_REASONS)[number];

/** At most this many requests per order, rejected ones included. */
export const CANCELLATION_REQUEST_LIMIT = 3;
export const CANCELLATION_NOTE_MAX = 500;
export const REJECTION_REASON_MIN = 5;
export const REJECTION_REASON_MAX = 300;

// Control characters except the line break are refused (no secrets or markup through a free-text field).
// eslint-disable-next-line no-control-regex
const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;

/** Trimmed text with inner spaces and tabs collapsed and line breaks kept (at most one blank line between paragraphs). */
export function cleanMultiline(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** `POST /api/v1/me/orders/{id}/cancellation-request`: a reason code and a note of up to 500 characters, required for `other`. */
export const cancellationRequestBodySchema = z
  .object({
    reason: z.enum(CANCELLATION_REASONS, { required_error: "required", invalid_type_error: "invalid" }),
    note: z
      .string({ invalid_type_error: "invalid" })
      .nullish()
      .transform((value, ctx) => {
        const cleaned = cleanMultiline(value ?? "");
        if (CONTROL_EXCEPT_NEWLINE.test(cleaned)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "control_characters" });
          return z.NEVER;
        }
        if ([...cleaned].length > CANCELLATION_NOTE_MAX) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
          return z.NEVER;
        }
        return cleaned === "" ? null : cleaned;
      }),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.reason === "other" && !body.note) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "required" });
  });
export type CancellationRequestBody = z.output<typeof cancellationRequestBodySchema>;

/** `POST .../reject`: the reason the shopper reads verbatim, 5 to 300 characters. */
export const rejectBodySchema = z
  .object({
    reason: z
      .string({ required_error: "required", invalid_type_error: "invalid" })
      .transform((value, ctx) => {
        const cleaned = cleanMultiline(value);
        if (CONTROL_EXCEPT_NEWLINE.test(cleaned)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "control_characters" });
          return z.NEVER;
        }
        const length = [...cleaned].length;
        if (length < REJECTION_REASON_MIN) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_short" });
          return z.NEVER;
        }
        if (length > REJECTION_REASON_MAX) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
          return z.NEVER;
        }
        return cleaned;
      }),
  })
  .strict();
export type RejectBody = z.output<typeof rejectBodySchema>;

export const CANCELLATION_QUEUE_TABS = ["pending", "approved", "rejected"] as const;
export type CancellationQueueTab = (typeof CANCELLATION_QUEUE_TABS)[number];

/** `GET /api/v1/admin/cancellation-requests?tab=&q=&page=`. */
export const adminCancellationListQuerySchema = adminListQuerySchema.extend({ tab: z.enum(CANCELLATION_QUEUE_TABS).default("pending") });
export type AdminCancellationListQuery = z.output<typeof adminCancellationListQuerySchema>;

export interface AdminCancellationListItem {
  id: string;
  requestedAt: string;
  orderId: string;
  orderNumber: number;
  purchaserName: string;
  purchaserPhone: string;
  orderState: OrderState;
  payableTotalToman: number;
  reason: string;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  decidedByName: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
}

export interface AdminCancellationList {
  items: AdminCancellationListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Every pending request, whatever the tab or search: the tab label and the nav badge show it. */
  pendingCount: number;
}
