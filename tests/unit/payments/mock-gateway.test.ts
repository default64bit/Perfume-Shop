// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createMockGatewayHandlers, isMockGatewayEnabled } from "../../../server/payments/mock-gateway";
import { createMockGatewayState, createMockPaymentProvider, MOCK_SCENARIOS } from "../../../server/payments/mock-provider";

const SITE = "https://shop.test";
const CALLBACK = `${SITE}/api/v1/payments/callback/mock`;

async function setup(appEnv = "local") {
  const state = createMockGatewayState();
  const provider = createMockPaymentProvider(state);
  const issued = await provider.initiate({ intentId: "i1", attemptId: "a1", amountToman: 250_000, callbackUrl: CALLBACK, description: "Wallet top-up" });
  if (!issued.ok) throw new Error("not issued");
  const handlers = createMockGatewayHandlers({ state, appEnv: () => appEnv, siteUrl: () => SITE });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.get("/dev/mock-gateway/:authority", handlers.page);
  router.post("/dev/mock-gateway/:authority", handlers.choose);
  app.use(router);
  const web = toWebHandler(app);
  return {
    state,
    provider,
    authority: issued.authority,
    get: (authority: string) => web(new Request(`${SITE}/dev/mock-gateway/${authority}`)),
    post: (authority: string, scenario: string) =>
      web(new Request(`${SITE}/dev/mock-gateway/${authority}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ scenario }).toString(), redirect: "manual" })),
  };
}

describe("mock gateway enablement", () => {
  it.each([["local", true], ["test", true], ["staging", false], ["production", false], ["", false], [undefined, false]])("is %s for APP_ENV %j", (appEnv, expected) => {
    expect(isMockGatewayEnabled(appEnv as string | undefined)).toBe(expected);
  });

  it.each(["staging", "production"])("answers 404 for the page and the choice in %s, touching nothing", async (appEnv) => {
    const { get, post, authority, state } = await setup(appEnv);
    expect((await get(authority)).status).toBe(404);
    expect((await post(authority, "success")).status).toBe(404);
    expect(state.payments.get(authority)!.scenario).toBeNull();
  });
});

describe("mock gateway page", () => {
  it("shows the amount and one button per scripted ending, as HTML that is never cached or indexed", async () => {
    const { get, authority } = await setup();
    const res = await get(authority);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const html = await res.text();
    expect(html).toContain("Mock payment gateway");
    expect(html).toContain("250,000");
    for (const scenario of MOCK_SCENARIOS) expect(html).toContain(`value="${scenario}"`);
    expect(html).toContain(`method="post"`);
  });

  it("answers 404 for an authority it never issued, and for one that is not an authority at all", async () => {
    const { get } = await setup();
    expect((await get("MOCK-404")).status).toBe(404);
    expect((await get("<script>alert(1)</script>")).status).toBe(404);
  });

  it("escapes everything it prints", async () => {
    const { get, authority, state } = await setup();
    state.payments.get(authority)!.description = `<img src=x onerror="alert(1)">`;
    const html = await (await get(authority)).text();
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

describe("choosing an ending", () => {
  it.each([
    ["success", "OK"],
    ["failed", "OK"],
    ["unknown", "OK"],
    ["amount_mismatch", "OK"],
    ["already_verified", "OK"],
    ["timeout", "OK"],
    ["nok", "NOK"],
  ])("scripts %s and sends the browser back to the callback with Status=%s", async (scenario, status) => {
    const { post, authority, state } = await setup();
    const res = await post(authority, scenario);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${CALLBACK}?Authority=${authority}&Status=${status}`);
    expect(state.payments.get(authority)!.scenario).toBe(scenario);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("the chosen ending is what the adapter later verifies", async () => {
    const { post, authority, provider } = await setup();
    await post(authority, "failed");
    expect((await provider.verify({ intentId: "i1", attemptId: "a1", authority, amountToman: 250_000 })).status).toBe("failed");
  });

  it("refuses a scenario it does not script, changing nothing", async () => {
    const { post, authority, state } = await setup();
    for (const scenario of ["", "root", "success; x", "__proto__"]) {
      expect((await post(authority, scenario)).status, scenario).toBe(400);
    }
    expect(state.payments.get(authority)!.scenario).toBeNull();
  });

  it("answers 404 for an authority it never issued", async () => {
    const { post } = await setup();
    expect((await post("MOCK-404", "success")).status).toBe(404);
  });

  it("never redirects off the site: a payment whose callback URL is on another origin is refused", async () => {
    const { post, authority, state } = await setup();
    state.payments.get(authority)!.callbackUrl = "https://evil.example/steal";
    const res = await post(authority, "success");
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
  });
});
