// @vitest-environment node
import { createApp, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import { popularItemsSchema } from "../../../shared/schemas/popular";
import { createPopularHandler } from "../../../server/services/popular.handler";

const items = { items: [] };
function appWith(itemsFor: Parameters<typeof createPopularHandler>[0]) {
  const app = createApp();
  app.use("/api/v1/catalog/popular", createPopularHandler(itemsFor));
  return toWebHandler(app);
}
const get = (handler: ReturnType<typeof appWith>, qs: string) => handler(new Request(`http://x/api/v1/catalog/popular${qs}`));

describe("GET /api/v1/catalog/popular", () => {
  it("answers 200 with schema-valid items for each single filter and passes the filter through", async () => {
    const itemsFor = vi.fn(async () => items);
    const handler = appWith(itemsFor);
    for (const [qs, filter] of [
      ["?gender=women", { gender: "women" }],
      ["?gender=men", { gender: "men" }],
      ["?temperature=cold", { temperature: "cold" }],
      ["?temperature=warm", { temperature: "warm" }],
    ] as const) {
      const res = await get(handler, qs);
      expect(res.status).toBe(200);
      expect(popularItemsSchema.safeParse(await res.json()).success).toBe(true);
      expect(itemsFor).toHaveBeenLastCalledWith(expect.anything(), filter);
    }
  });

  it.each(["", "?gender=women&temperature=cold", "?gender=both", "?temperature=hot", "?gender=men&x=1"])("rejects %j with 400 before touching data", async (qs) => {
    const itemsFor = vi.fn(async () => items);
    const res = await get(appWith(itemsFor), qs);
    expect(res.status).toBe(400);
    expect(itemsFor).not.toHaveBeenCalled();
  });

  it("carries no cookie or user data", async () => {
    const res = await get(appWith(async () => items), "?gender=men");
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
