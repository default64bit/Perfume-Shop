// @vitest-environment node
import { createApp, eventHandler, toWebHandler } from "h3";
import { describe, expect, it } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { classifyWalletSearch } from "../../../server/services/admin-wallets.service";
import { parseQuery } from "../../../server/utils/parse-query";
import { adminWalletListQuerySchema } from "../../../shared/schemas/admin-wallets";

function call(search: string) {
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  app.use("/api/v1/admin/wallets", eventHandler((event) => parseQuery(event, adminWalletListQuerySchema)));
  return toWebHandler(app)(new Request(`http://x/api/v1/admin/wallets${search}`));
}

describe("admin wallets list query", () => {
  it("defaults to page 1 with no filter", async () => {
    expect(await (await call("")).json()).toEqual({ page: 1 });
  });

  it("parses each filter, the page and a trimmed q", async () => {
    for (const filter of ["balance", "held", "pending"]) expect(await (await call(`?filter=${filter}`)).json()).toEqual({ page: 1, filter });
    expect(await (await call("?filter=held&page=3&q=%20sara%20")).json()).toEqual({ filter: "held", page: 3, q: "sara" });
  });

  for (const bad of ["filter=all", "filter=", "filter=Balance", "page=0", "page=x", `q=${"x".repeat(201)}`]) {
    it(`rejects ${bad.slice(0, 14)} with 400 validation_failed and fieldErrors`, async () => {
      const res = await call(`?${bad}`);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.data.code).toBe("validation_failed");
      expect(Object.keys(body.data.fieldErrors)).toHaveLength(1);
    });
  }
});

describe("admin wallets search classification", () => {
  it("is empty without text", () => {
    expect(classifyWalletSearch(undefined)).toEqual({});
  });

  it("treats an Iranian mobile in any form as an exact phone", () => {
    for (const q of ["09121234567", "+989121234567", "۰۹۱۲۱۲۳۴۵۶۷"]) expect(classifyWalletSearch(q), q).toEqual({ phoneE164: "+989121234567" });
  });

  it("treats anything else as a normalized, escaped name pattern", () => {
    expect(classifyWalletSearch("رضائي")).toEqual({ namePattern: "%رضایی%" });
    expect(classifyWalletSearch("Ali_")).toEqual({ namePattern: "%ali\\_%" });
  });
});
