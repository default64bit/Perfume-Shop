// @vitest-environment node
import { createApp, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createCartCheckHandler } from "../../../server/services/catalog-cart-check.handler";
import { cartCheckQuerySchema, cartCheckResultSchema } from "../../../shared/schemas/cart-check";
import { PRIVATE_CACHE_CONTROL } from "../../../shared/utils/route-rules";

const A = "0190a000-0000-7000-8000-0000000000a1";
const B = "0190a000-0000-7000-8000-0000000000a2";
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`;

function setup() {
  const check = vi.fn(async (lines: { perfumeId: string; sizeMl: number }[]) => ({
    lines: lines.map((l) => ({ ...l, status: "ok" as const, priceToman: 1000 })),
  }));
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  app.use("/api/v1/catalog/cart-check", createCartCheckHandler(check));
  const web = toWebHandler(app);
  return { check, get: (qs: string) => web(new Request(`http://x/api/v1/catalog/cart-check${qs}`)) };
}

describe("GET /api/v1/catalog/cart-check", () => {
  it("answers a valid request with a schema-valid body, no-store and no cookie", async () => {
    const { check, get } = setup();
    const res = await get(`?lines=${A}:10,${B}:30`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_CACHE_CONTROL);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(cartCheckResultSchema.safeParse(await res.json()).success).toBe(true);
    expect(check).toHaveBeenCalledWith([{ perfumeId: A, sizeMl: 10 }, { perfumeId: B, sizeMl: 30 }]);
  });

  it("accepts 20 lines and rejects 21", async () => {
    const { get } = setup();
    const many = (n: number) => Array.from({ length: n }, (_, i) => `${id(i)}:10`).join(",");
    expect((await get(`?lines=${many(20)}`)).status).toBe(200);
    expect((await get(`?lines=${many(21)}`)).status).toBe(400);
  });

  it.each(["", "?lines=", "?lines=nope", `?lines=${A}`, `?lines=${A}:`, `?lines=${A}:0`, `?lines=${A}:-5`, `?lines=${A}:1.5`, `?lines=${A}:100000`, `?lines=${A}:10,bad`, `?lines=not-a-uuid-at-all-not-a-uuid-at-all!:10`])(
    "rejects %j with 400 and reads nothing",
    async (qs) => {
      const { check, get } = setup();
      expect((await get(qs)).status).toBe(400);
      expect(check).not.toHaveBeenCalled();
    },
  );

  it("deduplicates repeated lines", () => {
    expect(cartCheckQuerySchema.parse({ lines: `${A}:10,${A}:10,${A}:30` }).lines).toHaveLength(2);
  });
});
