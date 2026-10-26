import { useMutation } from "@tanstack/vue-query";
import type { ContactFormToken } from "~~/shared/schemas/contact-message";
import { parseApiError } from "~~/shared/utils/api-error-client";
import type { ContactValues } from "~~/shared/utils/contact-page";
import { postJson } from "~/utils/post-json";

/** A token is accepted for two hours; the page treats it as stale a minute early so a slow send never races the limit. */
const TOKEN_FRESH_MS = 2 * 60 * 60 * 1000 - 60_000;

export type ContactSendOutcome = { status: "sent" } | { status: "rate_limited" } | { status: "too_fast" } | { status: "failed" };

/**
 * Sending a Contact message (contact-page spec "Form token handling"). The single-use form token is fetched on the
 * client after mount and again after each successful send; a token that is stale, or never arrived, is replaced
 * first when the visitor submits. The server owns every rule (the 3-second minimum, the limits); this only
 * translates its answer. The hidden honeypot value travels with the fields.
 */
export function useContactMessage() {
  const { locale } = useI18n();
  let token: { value: string; at: number } | null = null;

  const tokenMutation = useMutation({
    mutationFn: () => $fetch<ContactFormToken>("/api/v1/public/contact/token", { headers: { accept: "application/json" } }),
    retry: false,
  });
  const sendMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => postJson<{ ok: true }>("/api/v1/public/contact", body),
    retry: false,
  });

  /** Fetches a fresh token; false when the request failed (the page is still usable, submit tries again). */
  async function refreshToken(): Promise<boolean> {
    try {
      const next = await tokenMutation.mutateAsync();
      token = { value: next.token, at: Date.now() };
      return true;
    } catch {
      return false;
    }
  }

  async function send(values: ContactValues, honeypot: string): Promise<ContactSendOutcome> {
    if (!token || Date.now() - token.at > TOKEN_FRESH_MS) await refreshToken();
    if (!token) return { status: "failed" };
    try {
      await sendMutation.mutateAsync({ ...values, locale: locale.value === "en" ? "en" : "fa", token: token.value, website: honeypot });
    } catch (error) {
      const { status, code } = parseApiError(error);
      if (status === 429 || code === "contact_rate_limited") return { status: "rate_limited" };
      if (code === "contact_too_fast") return { status: "too_fast" }; // the same token is valid a moment later
      token = null; // expired, invalid or unreachable: the next submit asks for a fresh one
      return { status: "failed" };
    }
    token = null; // single use
    void refreshToken();
    return { status: "sent" };
  }

  return { send, refreshToken, sending: computed(() => sendMutation.isPending.value) };
}
