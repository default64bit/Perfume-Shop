import type { Db } from "../database/types";
import type { OtpRequestResponse } from "../../shared/schemas/auth";
import type { Locale } from "../../shared/constants/database-enums";
import type { SmsProvider } from "../notifications/providers";
import * as challenges from "../repositories/otp-challenges.repository";
import * as sendEvents from "../repositories/otp-send-events.repository";
import * as users from "../repositories/users.repository";
import { serviceUnavailable, tooManyRequests } from "../utils/domain-errors";
import {
  IP_LIMITS,
  LONGEST_WINDOW_SECONDS,
  OTP_LIFETIME_SECONDS,
  PHONE_LIMITS,
  RESEND_INTERVAL_SECONDS,
  resendRetryAfter,
  rollingLimitRetryAfter,
} from "./otp-limits";

/** Semantic SMS event key; the adapter maps it (and the locale) to its provider template. */
export const OTP_EVENT_KEY = "otp";

export interface AuthServiceDeps {
  db: Db;
  sms: SmsProvider;
  /** Injected so tests control time. */
  now: () => Date;
  /** Uniform integer in `[0, maxExclusive)` from a cryptographically secure source. */
  randomInt: (maxExclusive: number) => number;
  /** The single startup boolean from `server/utils/auth-config.ts`; no other code decides. */
  exposeTestCode: boolean;
}

export interface OtpRequestArgs {
  /** Already normalized to `+989XXXXXXXXX`. */
  phone: string;
  locale: Locale;
  /** HMAC of the caller's IP; the raw address never reaches the service. */
  ipHash: string;
}

/** Five ASCII digits, leading zeros preserved. */
export function generateOtpCode(randomInt: AuthServiceDeps["randomInt"]): string {
  return String(randomInt(100_000)).padStart(5, "0");
}

/**
 * Issues a login code or re-sends the active one (there is no separate resend). The response is
 * identical for registered, unregistered and disabled phones and for new versus reused codes.
 */
export async function requestOtp(args: OtpRequestArgs, deps: AuthServiceDeps): Promise<OtpRequestResponse> {
  const { db, sms, now, randomInt } = deps;
  let smsFailed = false;
  let response!: OtpRequestResponse;

  await db.transaction(async (tx) => {
    // One request per phone at a time, so concurrent calls cannot both pass the limits.
    await challenges.lockPhone(tx, args.phone);

    const at = now();
    const since = new Date(at.getTime() - LONGEST_WINDOW_SECONDS * 1000);
    const phoneSends = await sendEvents.recentSendTimesForPhone(tx, args.phone, since);

    // The interval is measured from the last actual send, not the challenge row, so it holds
    // across invalidation.
    const tooSoon = resendRetryAfter(phoneSends, at);
    if (tooSoon !== null) throw tooManyRequests("otp_resend_too_soon", tooSoon);

    const ipSends = await sendEvents.recentSendTimesForIp(tx, args.ipHash, since);
    const limited = Math.max(
      rollingLimitRetryAfter(phoneSends, at, PHONE_LIMITS) ?? 0,
      rollingLimitRetryAfter(ipSends, at, IP_LIMITS) ?? 0,
    );
    if (limited > 0) throw tooManyRequests("otp_rate_limited", limited);

    let challenge = await challenges.findActiveLogin(tx, args.phone);
    if (challenge && (challenge.expiresAt <= at || challenge.code === null)) {
      await challenges.invalidate(tx, challenge.id, at);
      challenge = null;
    }
    challenge ??= await challenges.insertLogin(tx, {
      phoneE164: args.phone,
      code: generateOtpCode(randomInt),
      issuedAt: at,
      expiresAt: new Date(at.getTime() + OTP_LIFETIME_SECONDS * 1000),
    });
    const code = challenge.code!;

    // A disabled account takes the identical path but skips the provider, so it is
    // indistinguishable from an undelivered SMS.
    const status = await users.findStatusByPhone(tx, args.phone);
    if (status !== "disabled") {
      const delivered = await sms
        .send({ eventKey: OTP_EVENT_KEY, locale: args.locale, recipient: args.phone, tokens: [code] })
        .then((result) => result.ok)
        .catch(() => false);
      if (!delivered) {
        // A failed send is not counted and does not move the last-sent time; the challenge stays.
        smsFailed = true;
        return;
      }
    }

    await sendEvents.record(tx, { phoneE164: args.phone, ipHash: args.ipHash, sentAt: at });
    await challenges.touchLastSent(tx, challenge.id, at);

    response = {
      phone: args.phone,
      expiresIn: Math.max(1, Math.ceil((challenge.expiresAt.getTime() - at.getTime()) / 1000)),
      resendIn: RESEND_INTERVAL_SECONDS,
      ...(deps.exposeTestCode ? { testCode: code } : {}),
    };
  });

  if (smsFailed) throw serviceUnavailable("sms_unavailable");
  return response;
}
