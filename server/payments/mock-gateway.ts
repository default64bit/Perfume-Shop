import { createError, defineEventHandler, getRouterParam, readBody, sendRedirect, setResponseHeader, type H3Event } from "h3";
import { isMockScenario, MOCK_SCENARIOS, type MockGatewayState, type MockPayment, type MockScenario } from "./mock-provider";

// The dev-only hosted page of the mock payment adapter: where the browser lands instead of a real
// gateway, so every ending of the payments spec can be driven by hand or by an end-to-end test. It
// exists only when `APP_ENV` is `local` or `test` and answers 404 everywhere else.

const AUTHORITY = /^[A-Za-z0-9_-]{1,128}$/;
const LABELS: Record<MockScenario, string> = {
  success: "Pay successfully",
  failed: "Verification says failed",
  nok: "Cancel at the gateway (NOK)",
  unknown: "Verification is inconclusive (unknown)",
  amount_mismatch: "Verification reports a different amount",
  already_verified: "Verification says already verified",
  timeout: "Verification times out",
};

export const isMockGatewayEnabled = (appEnv: string | undefined): boolean => appEnv === "local" || appEnv === "test";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const notFound = () => createError({ statusCode: 404, statusMessage: "Not Found", data: { code: "not_found" } });

/** The callback the browser returns to: only on the site's own origin, with what the gateway would send. */
function callbackLocation(payment: MockPayment, scenario: MockScenario, siteUrl: string): string | null {
  try {
    const callback = new URL(payment.callbackUrl);
    if (callback.origin !== new URL(siteUrl).origin) return null;
    callback.searchParams.set("Authority", payment.authority);
    callback.searchParams.set("Status", scenario === "nok" ? "NOK" : "OK");
    return callback.toString();
  } catch {
    return null;
  }
}

function renderPage(payment: MockPayment): string {
  const buttons = MOCK_SCENARIOS.map(
    (scenario) => `<button type="submit" name="scenario" value="${scenario}">${escapeHtml(LABELS[scenario])}</button>`,
  ).join("\n      ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Mock payment gateway</title>
  <style>
    body { font: 16px/1.5 system-ui, sans-serif; background: #f3f1ee; color: #161616; margin: 0; display: grid; place-items: center; min-height: 100vh; }
    main { background: #fff; border: 1px solid #e4e0da; border-radius: 24px; padding: 28px; width: min(440px, calc(100vw - 32px)); }
    h1 { font-size: 20px; margin: 0 0 4px; }
    p { margin: 0 0 16px; color: #5b5751; }
    button { display: block; width: 100%; margin: 8px 0; padding: 12px 16px; border-radius: 999px; border: 1px solid #161616; background: #fff; color: #161616; font: inherit; cursor: pointer; }
    button[value="success"] { background: #161616; color: #fff; }
    small { color: #5b5751; }
  </style>
</head>
<body>
  <main>
    <h1>Mock payment gateway</h1>
    <p>Development only. Pay ${payment.amountToman.toLocaleString("en-US")} Toman${payment.description ? ` for: ${escapeHtml(payment.description)}` : ""}.</p>
    <form method="post" action="/dev/mock-gateway/${escapeHtml(payment.authority)}">
      ${buttons}
    </form>
    <small>Authority ${escapeHtml(payment.authority)}</small>
  </main>
</body>
</html>`;
}

export interface MockGatewayHandlerDeps {
  state: MockGatewayState;
  appEnv: () => string | undefined;
  siteUrl: () => string;
}

export function createMockGatewayHandlers({ state, appEnv, siteUrl }: MockGatewayHandlerDeps) {
  const payment = (event: H3Event): MockPayment => {
    setResponseHeader(event, "cache-control", "private, no-store");
    setResponseHeader(event, "x-robots-tag", "noindex");
    if (!isMockGatewayEnabled(appEnv())) throw notFound();
    const authority = getRouterParam(event, "authority") ?? "";
    const found = AUTHORITY.test(authority) ? state.payments.get(authority) : undefined;
    if (!found) throw notFound();
    return found;
  };

  return {
    /** The hosted page: the amount and one button per ending. */
    page: defineEventHandler((event) => {
      const found = payment(event);
      setResponseHeader(event, "content-type", "text/html; charset=utf-8");
      return renderPage(found);
    }),
    /** The chosen ending is scripted for this payment, then the browser returns to the callback. */
    choose: defineEventHandler(async (event) => {
      const found = payment(event);
      const body = (await readBody(event).catch(() => null)) as { scenario?: unknown } | null;
      if (!isMockScenario(body?.scenario)) throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });
      const target = callbackLocation(found, body.scenario, siteUrl());
      if (!target) throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });
      state.script(found.authority, body.scenario);
      return sendRedirect(event, target, 302);
    }),
  };
}
