// @vitest-environment node
import { createApp, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { searchSuggestionsSchema } from "../../../shared/schemas/search-suggestions";
import { createSearchSuggestionsHandler } from "../../../server/services/search-suggestions.handler";
import { apiCacheControlFor, PRIVATE_CACHE_CONTROL } from "../../../shared/utils/route-rules";

const empty = { perfumes: [], brands: [], notes: [] };
function setup() {
  const suggest = vi.fn(async (_event: unknown, _q: string) => empty);
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  app.use("/api/v1/catalog/search-suggestions", createSearchSuggestionsHandler(suggest));
  const web = toWebHandler(app);
  return { suggest, get: (qs: string) => web(new Request(`http://x/api/v1/catalog/search-suggestions${qs}`)) };
}

describe("GET /api/v1/catalog/search-suggestions", () => {
  it("answers 200 with schema-valid suggestions, never cacheable, no cookie", async () => {
    const { suggest, get } = setup();
    const res = await get("?q=rose");
    expect(res.status).toBe(200);
    expect(searchSuggestionsSchema.safeParse(await res.json()).success).toBe(true);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(suggest).toHaveBeenCalledWith(expect.anything(), "rose");
  });

  it("passes the raw text through (normalization belongs to the service)", async () => {
    const { suggest, get } = setup();
    await get(`?q=${encodeURIComponent("  گُل  ")}`);
    expect(suggest).toHaveBeenCalledWith(expect.anything(), "  گُل  ");
  });

  it("accepts exactly 100 characters and rejects 101", async () => {
    const { suggest, get } = setup();
    expect((await get(`?q=${"a".repeat(100)}`)).status).toBe(200);
    suggest.mockClear();
    expect((await get(`?q=${"a".repeat(101)}`)).status).toBe(400);
    expect(suggest).not.toHaveBeenCalled();
  });

  it.each(["", "?q[]=a", "?q=a&q=b"])("rejects a missing or malformed q (%j) with 400 before touching data", async (qs) => {
    const { suggest, get } = setup();
    expect((await get(qs)).status).toBe(400);
    expect(suggest).not.toHaveBeenCalled();
  });

  it("is a private route that is not on the public-cache allowlist", () => {
    expect(apiCacheControlFor("/api/v1/catalog/search-suggestions?q=rose")).toBe(PRIVATE_CACHE_CONTROL);
  });
});
