import { z } from "zod";

/**
 * `POST /api/v1/me/wallet/topups`: the amount in integer Toman (the adapter's limits are enforced by
 * the service, which knows them) and the shopper's locale, so the gateway callback can send them
 * back to the right language (the site default, Persian, when omitted).
 */
export const topupCreateSchema = z
  .object({
    amountToman: z.number({ required_error: "required", invalid_type_error: "invalid" }).int("invalid").positive("invalid").safe("invalid"),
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
