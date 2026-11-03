import { z } from "zod";
import { requiredOrInvalid } from "./issue-messages";

/**
 * `POST /api/v1/me/wallet/topups`: the amount in integer Toman (the adapter's limits are enforced by
 * the service, which knows them) and the shopper's locale, so the gateway callback can send them
 * back to the right language (the site default, Persian, when omitted).
 */
export const topupCreateSchema = z
  .object({
    amountToman: z.number(requiredOrInvalid).int("invalid").positive("invalid").safe("invalid"),
    locale: z.enum(["fa", "en"]).default("fa"),
  })
  .strict();
export type TopupCreateInput = z.infer<typeof topupCreateSchema>;

export interface TopupCreatedResponse {
  id: string;
  redirectUrl: string;
}

export interface TopupRedirectResponse {
  redirectUrl: string;
}

/**
 * What the wallet page shows after the gateway returns (wallet spec "The top-up lifecycle"):
 * `succeeded` (the wallet was credited), `not_completed` (cancelled, failed or expired, nothing
 * charged to the wallet), `under_review` ("we couldn't confirm it yet": an admin is checking),
 * `replaced` (the shopper paid on a link a newer redirect replaced; any charge is returned) and
 * `pending` (still waiting for the gateway or for the single verification).
 */
export const TOPUP_OUTCOMES = ["succeeded", "not_completed", "under_review", "late", "replaced", "pending"] as const;
export type TopupOutcome = (typeof TOPUP_OUTCOMES)[number];

/** `GET /api/v1/me/wallet/topups/{id}`: the top-up's outcome, for its owner only. */
export interface TopupResultResponse {
  id: string;
  amountToman: number;
  outcome: TopupOutcome;
}
