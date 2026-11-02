// @vitest-environment node
import { createApp, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { catalogListPageSchema, type CatalogListPage } from "../../../shared/schemas/catalog-list";
import { createCatalogListHandler } from "../../../server/services/catalog-list.handler";
import { invalidCursor } from "../../../server/services/catalog-list.service";
import { apiCacheControlFor, NO_STORE_CACHE_CONTROL, PUBLIC_API_CACHE_CONTROL } from "../../../shared/utils/route-rules";

const empty: CatalogListPage = { items: [], nextCursor: null, unknownIds: [], promotion: null, promotionUnavailable: false };
type Input = { query: Record<string, unknown>; cursor: string | null };
function setup(list: (event: unknown, input: Input) => Promise<CatalogListPage> = async () => empty) {
  const spy = vi.fn(list);
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  app.use("/api/v1/catalog/perfumes", createCatalogListHandler(spy));
  const web = toWebHandler(app);
  return { spy, get: (qs = "") => web(new Request(`http://x/api/v1/catalog/perfumes${qs}`)) };
}

describe("GET /api/v1/catalog/perfumes", () => {
  it("answers 200 with a schema-valid page, public-cacheable for the plain and facet-only requests", async () => {
    const { get } = setup();
    for (const qs of ["", "?gender=women&sort=cheapest", "?brand=0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01&available=1"]) {
      const res = await get(qs);
      expect(res.status).toBe(200);
      expect(catalogListPageSchema.safeParse(await res.json()).success).toBe(true);
      expect(res.headers.get("cache-control"), qs).toBe(PUBLIC_API_CACHE_CONTROL);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });

  it("answers no-store when the request carries q, priceMin, priceMax, size or promotion", async () => {
    const { get } = setup();
    for (const qs of ["?q=oud", "?priceMin=1000", "?priceMax=9000", "?size=50", "?gender=men&q=rose", "?promotion=0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01"]) {
      expect((await get(qs)).headers.get("cache-control"), qs).toBe(NO_STORE_CACHE_CONTROL);
    }
  });

  it("never answers 400 for bad values: it passes the raw query on and the service drops them", async () => {
    const { spy, get } = setup();
    const res = await get("?sort=foo&brand=not-a-uuid&priceMin=abc&gender=women&utm_source=x");
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith(expect.anything(), { query: expect.objectContaining({ sort: "foo", gender: "women" }), cursor: null });
  });

  it("passes the cursor through and answers 400 invalid_cursor when the service rejects it", async () => {
    const { spy, get } = setup(async (_event, input) => {
      if (input.cursor === "bad") throw invalidCursor();
      return empty;
    });
    expect((await get("?cursor=abc")).status).toBe(200);
    expect(spy).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ cursor: "abc" }));
    const res = await get("?cursor=bad");
    expect(res.status).toBe(400);
    expect((await res.json()).data.code).toBe("invalid_cursor");
    expect(res.headers.get("cache-control") ?? "").not.toContain("public");
  });

  it("treats a repeated cursor as malformed and an empty cursor as absent", async () => {
    const { spy, get } = setup();
    const res = await get("?cursor=a&cursor=b");
    expect(res.status).toBe(400);
    expect((await res.json()).data.code).toBe("invalid_cursor");
    expect(spy).not.toHaveBeenCalled();
    expect((await get("?cursor=")).status).toBe(200);
    expect(spy).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ cursor: null }));
  });

  it("is on the public-cache allowlist", () => {
    expect(apiCacheControlFor("/api/v1/catalog/perfumes?sort=oldest")).toBe(PUBLIC_API_CACHE_CONTROL);
  });
});
