import { defineEventHandler, getRequestIP, setResponseHeader, type H3Event } from "h3";
import type { OtpRequestResponse } from "../../shared/schemas/auth";
import {
  phoneChangeRequestSchema,
  phoneChangeVerifySchema,
  type PhoneChangeVerifyResponse,
} from "../../shared/schemas/phone-change";
import type { Locale } from "../../shared/constants/database-enums";
import { parseBody } from "../utils/parse-body";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface PhoneChangeHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  phoneChange: {
    request: (input: { userId: string; phone: string; locale: Locale; ip: string }) => Promise<OtpRequestResponse>;
    verify: (input: {
      userId: string;
      sessionId: string;
      phone: string;
      code: string;
      correlationId?: string;
    }) => Promise<PhoneChangeVerifyResponse>;
  };
  /** Records only the event name and outcome code, never the phone, the code or the body. */
  log?: (event: H3Event, name: string, outcome: string) => void;
}

/**
 * The signed-in shopper's phone-change endpoints (profile spec "Edit profile identity"). A caller
 * without a valid session gets 401 before anything is read or written; every answer is
 * `private, no-store`; the account is always the session's own. Origin CSRF for these POSTs is
 * applied by the `/api/v1` middleware.
 */
export function createPhoneChangeHandlers({ resolveSession, phoneChange, log }: PhoneChangeHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };
  const outcomeOf = (error: unknown) => (error as { data?: { code?: string } }).data?.code ?? "internal_error";

  return {
    request: defineEventHandler(async (event): Promise<OtpRequestResponse> => {
      const session = await user(event);
      const body = await parseBody(event, phoneChangeRequestSchema);
      try {
        const result = await phoneChange.request({
          userId: session.userId,
          phone: body.phone,
          locale: body.locale,
          ip: getRequestIP(event, { xForwardedFor: true }) ?? "unknown",
        });
        log?.(event, "phone_change_request", "sent");
        return result;
      } catch (error) {
        log?.(event, "phone_change_request", outcomeOf(error));
        throw error;
      }
    }),
    verify: defineEventHandler(async (event): Promise<PhoneChangeVerifyResponse> => {
      const session = await user(event);
      const body = await parseBody(event, phoneChangeVerifySchema);
      try {
        const result = await phoneChange.verify({
          userId: session.userId,
          sessionId: session.sessionId,
          phone: body.phone,
          code: body.code,
          correlationId: (event.context.requestId as string | undefined) ?? undefined,
        });
        log?.(event, "phone_change_verify", "changed");
        return result;
      } catch (error) {
        log?.(event, "phone_change_verify", outcomeOf(error));
        throw error;
      }
    }),
  };
}
