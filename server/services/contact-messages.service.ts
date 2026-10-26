import type { Db } from "../database/types";
import type { ContactFormToken, ContactMessageSubmit } from "../../shared/schemas/contact-message";
import * as repository from "../repositories/contact-messages.repository";
import type { WindowCounts } from "../repositories/contact-messages.repository";
import { CONTACT_TOKEN_MAX_AGE_MS, CONTACT_TOKEN_MIN_AGE_MS, issueContactToken, verifyContactToken } from "../utils/contact-token";
import { contactRateLimited, contactTokenExpired, contactTokenInvalid, contactTooFast } from "../utils/domain-errors";
import { recordNotificationEvent } from "./notification-events.service";

// Sending a Contact message (shop-content spec "Contact messages"). The form token is the idempotency key: its id is
// unique in `contact_messages`, so a retry or a double click stores one row and returns the same success. The
// counts behind the rate limits come from the stored rows, taken under advisory locks so parallel submissions
// cannot race past a limit. The inbox item is written in the message's own transaction; delivery to Telegram happens
// later in the worker and can never undo the message.

export interface ContactMessageDeps {
  db: Db;
  now: () => Date;
  /** The deployment secret the token signature is derived from. */
  secret: string;
}

/** Per address, per phone and per signed-in account. */
export const CONTACT_LIMIT_PER_HOUR = 3;
export const CONTACT_LIMIT_PER_DAY = 10;

/** Who is sending: the keyed hash of their address (never the address) and their account when signed in. */
export interface ContactCaller {
  ipHash: string;
  userId: string | null;
}

export const SUCCESS = { ok: true } as const;
export type ContactSubmitResult = typeof SUCCESS;

export function newContactFormToken({ now, secret }: Pick<ContactMessageDeps, "now" | "secret">): ContactFormToken {
  const { token, issuedAt } = issueContactToken(secret, now());
  return { token, issuedAt: issuedAt.toISOString() };
}

const overLimit = (counts: WindowCounts) => counts.lastHour >= CONTACT_LIMIT_PER_HOUR || counts.lastDay >= CONTACT_LIMIT_PER_DAY;

export async function submitContactMessage(deps: ContactMessageDeps, input: ContactMessageSubmit, caller: ContactCaller): Promise<ContactSubmitResult> {
  // A filled honeypot looks like a success and stores nothing: a bot learns nothing from the answer.
  if (input.website !== undefined && input.website.trim() !== "") return SUCCESS;

  const token = verifyContactToken(deps.secret, input.token);
  if (!token) throw contactTokenInvalid();

  // A token that already produced a message answers with the same success, whatever its age.
  if (await repository.tokenIsUsed(deps.db, token.tokenId)) return SUCCESS;

  const now = deps.now();
  const age = now.getTime() - token.issuedAt.getTime();
  if (age < CONTACT_TOKEN_MIN_AGE_MS) throw contactTooFast();
  if (age > CONTACT_TOKEN_MAX_AGE_MS) throw contactTokenExpired();

  return deps.db.transaction(async (tx) => {
    const keys = [`ip:${caller.ipHash}`, `phone:${input.phone}`, ...(caller.userId ? [`user:${caller.userId}`] : [])];
    await repository.lockSubmissionKeys(tx, keys);

    // Another request with the same token may have stored it while this one waited for the lock.
    if (await repository.tokenIsUsed(tx, token.tokenId)) return SUCCESS;

    const counts = await Promise.all([
      repository.countSince(tx, { ipHash: caller.ipHash }, now),
      repository.countSince(tx, { phoneE164: input.phone }, now),
      ...(caller.userId ? [repository.countSince(tx, { userId: caller.userId }, now)] : []),
    ]);
    if (counts.some(overLimit)) throw contactRateLimited();

    const id = await repository.insertMessage(tx, {
      userId: caller.userId,
      givenName: input.givenName,
      familyName: input.familyName,
      phoneE164: input.phone,
      body: input.message,
      locale: input.locale,
      ipHash: caller.ipHash,
      tokenId: token.tokenId,
      createdAt: now,
    });
    // Nothing was stored when the token id was already taken: the message exists, so this is the same success.
    if (id === undefined) return SUCCESS;

    await recordNotificationEvent(tx, { kind: "attention", type: "contact.message_waiting", ids: { messageId: id }, tokens: {} });
    return SUCCESS;
  });
}
