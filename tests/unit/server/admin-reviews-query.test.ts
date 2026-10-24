// @vitest-environment node
import { createApp, eventHandler, toWebHandler } from "h3";
import { describe, expect, it } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { classifySearch } from "../../../server/services/admin-reviews.service";
import { parseQuery } from "../../../server/utils/parse-query";
import { adminReviewListQuerySchema } from "../../../shared/schemas/admin-reviews";

function call(search: string) {
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  app.use("/api/v1/admin/reviews", eventHandler((event) => parseQuery(event, adminReviewListQuerySchema)));
  return toWebHandler(app)(new Request(`http://x/api/v1/admin/reviews${search}`));
}

describe("admin reviews list query", () => {
  it("defaults to the pending tab on page 1", async () => {
    expect(await (await call("")).json()).toEqual({ page: 1, status: "pending" });
  });

  it("parses every status, the ranking, the page and a trimmed q", async () => {
    for (const status of ["pending", "verified", "rejected", "hidden"]) {
      expect(await (await call(`?status=${status}`)).json()).toEqual({ page: 1, status });
    }
    expect(await (await call("?status=hidden&ranking=3&page=2&q=%20oud%20")).json()).toEqual({ status: "hidden", ranking: 3, page: 2, q: "oud" });
  });

  for (const bad of ["status=all", "status=", "ranking=0", "ranking=6", "ranking=2.5", "ranking=abc", "page=0", "page=x", `q=${"x".repeat(201)}`]) {
    it(`rejects ${bad.slice(0, 14)} with 400 validation_failed and fieldErrors`, async () => {
      const res = await call(`?${bad}`);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.data.code).toBe("validation_failed");
      expect(Object.keys(body.data.fieldErrors)).toHaveLength(1);
    });
  }
});

describe("admin reviews search classification", () => {
  it("is empty without text", () => {
    expect(classifySearch(undefined)).toEqual({});
    expect(classifySearch("")).toEqual({});
  });

  it("treats an Iranian mobile in any form or digit script as an exact phone", () => {
    for (const q of ["09121234567", "9121234567", "+989121234567", "۰۹۱۲۱۲۳۴۵۶۷", "0912 123 4567"]) {
      expect(classifySearch(q), q).toEqual({ phoneE164: "+989121234567" });
    }
  });

  it("treats anything else as a normalized, escaped contains pattern", () => {
    expect(classifySearch("Sultan Oud")).toEqual({ pattern: "%sultan oud%" });
    expect(classifySearch("كيميا")).toEqual({ pattern: "%کیمیا%" });
    expect(classifySearch("100%_")).toEqual({ pattern: "%100\\%\\_%" });
    // Not a mobile: too short, a landline, or mixed with text.
    expect(classifySearch("0912123")).toEqual({ pattern: "%0912123%" });
    expect(classifySearch("02112345678")).toEqual({ pattern: "%02112345678%" });
  });
});
