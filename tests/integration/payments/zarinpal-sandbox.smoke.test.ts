// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createZarinpalProvider } from "../../../server/payments/zarinpal-provider";

// A real round trip against Zarinpal's sandbox (https://sandbox.zarinpal.com): payment request,
// StartPay page, the OK callback, one verification, and the repeat that must read as already verified.
// It uses a throwaway random merchant id (the sandbox accepts any UUID) and a fake amount, so no real
// account, money or card is involved. It talks to a third party, so it NEVER runs unless asked:
//
//   ZARINPAL_SANDBOX_SMOKE=1 pnpm test:zarinpal-smoke
//
// CI does not set the flag and the whole suite is skipped there.
const enabled = process.env.ZARINPAL_SANDBOX_SMOKE === "1";

describe.skipIf(!enabled)("Zarinpal sandbox smoke test", () => {
  it("requests a payment, opens StartPay, follows the OK callback and verifies it once", { timeout: 60_000 }, async () => {
    const provider = createZarinpalProvider({ merchantId: randomUUID(), sandbox: true, timeoutMs: 20_000 });
    const request = { intentId: randomUUID(), attemptId: randomUUID(), amountToman: 1_000, callbackUrl: "https://shop.example.test/api/v1/payments/callback/zarinpal", description: "Sandbox smoke test" };

    const started = await provider.initiate(request);
    expect(started.ok, started.ok ? "" : `initiation refused: ${started.diagnostic}`).toBe(true);
    if (!started.ok) return;
    expect(started.authority).toMatch(/^S[0-9A-Za-z]{35}$/);
    expect(started.redirectUrl).toBe(`https://sandbox.zarinpal.com/pg/StartPay/${started.authority}`);

    // StartPay: the sandbox page offers an OK and a NOK link instead of a card form.
    const page = await fetch(started.redirectUrl, { redirect: "manual" });
    expect(page.status).toBe(200);
    const html = await page.text();
    const link = /href=["']([^"']*Status=OK[^"']*)["']/i.exec(html)?.[1];
    expect(link, "the sandbox StartPay page no longer shows an OK link").toBeTruthy();
    const okUrl = new URL(link!.replaceAll("&amp;", "&"), started.redirectUrl);

    // The OK link sends the browser through the sandbox and then to our callback URL with Authority and
    // Status appended. Follow the redirects by hand (never to the callback itself) until it gets there.
    let next = okUrl;
    let location: URL | null = null;
    for (let hop = 0; hop < 6 && !location; hop += 1) {
      const response = await fetch(next, { redirect: "manual" });
      expect([301, 302, 303, 307, 308], `hop ${hop} answered ${response.status}`).toContain(response.status);
      const target = new URL(response.headers.get("location")!, next);
      if (`${target.origin}${target.pathname}` === request.callbackUrl) location = target;
      else next = target;
    }
    expect(location, "the sandbox never redirected to the callback URL").not.toBeNull();
    const callback = provider.parseCallback(Object.fromEntries(location!.searchParams));
    expect(callback).toEqual({ authority: started.authority, reported: "ok" });

    const verification = { intentId: request.intentId, attemptId: request.attemptId, authority: started.authority, amountToman: request.amountToman };
    const first = await provider.verify(verification);
    expect(first).toMatchObject({ status: "succeeded", diagnostic: "verified", amountToman: 1_000, authority: started.authority });
    expect(first.providerReference).toMatch(/^\d+$/);

    // A repeat is answered 101 by Zarinpal and must never read as a second success.
    const again = await provider.verify(verification);
    expect(again).toMatchObject({ status: "unknown", diagnostic: "already_verified", providerReference: null });

    // A different amount for the same authority is never a success either.
    const wrong = await provider.verify({ ...verification, amountToman: 2_000 });
    expect(wrong.status).not.toBe("succeeded");
  });

  it("answers a verification of an authority that was never paid as not succeeded", { timeout: 60_000 }, async () => {
    const provider = createZarinpalProvider({ merchantId: randomUUID(), sandbox: true, timeoutMs: 20_000 });
    const started = await provider.initiate({ intentId: randomUUID(), attemptId: randomUUID(), amountToman: 1_000, callbackUrl: "https://shop.example.test/cb" });
    if (!started.ok) throw new Error(`initiation refused: ${started.diagnostic}`);
    const result = await provider.verify({ intentId: "i", attemptId: "a", authority: started.authority, amountToman: 1_000 });
    expect(result.status).toBe("failed");
    expect(result.providerReference).toBeNull();
  });
});
