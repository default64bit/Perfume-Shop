// @vitest-environment node
import { createApp, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import { landingFeedSchema } from "../../../shared/schemas/landing";
import { createLandingFeedHandler } from "../../../server/services/landing-feed.handler";

function appWith(builders: ReturnType<Parameters<typeof createLandingFeedHandler>[0]>) {
  const app = createApp();
  app.use("/api/v1/public/landing", createLandingFeedHandler(() => builders));
  return toWebHandler(app);
}
const ok = { hero: async () => ({ slides: [] }), offers: async () => ({ ticker: [], banners: [] }), popular: async () => ({ items: [] }), notes: async () => ({ fa: [], en: [] }), faq: async () => ({ entries: [] }) };

describe("GET /api/v1/public/landing", () => {
  it("answers 200 with a schema-valid feed, no cookie and no user data", async () => {
    const res = await appWith(ok)(new Request("http://x/api/v1/public/landing", { headers: { cookie: "session=abc" } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    const body = await res.json();
    expect(landingFeedSchema.safeParse(body).success).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/session|user/i);
  });

  it("still answers 200 when one section fails, flagging only that section", async () => {
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const res = await appWith({ ...ok, popular: async () => Promise.reject(new Error("db down")) })(new Request("http://x/api/v1/public/landing"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.popular).toEqual({ status: "failed" });
    expect(body.hero.status).toBe("ok");
    expect(spy.mock.calls.map(String).join("")).toContain("landing section failed");
    spy.mockRestore();
  });
});
