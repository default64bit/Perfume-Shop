// @vitest-environment node
import { createApp, createError, eventHandler, toWebHandler } from "h3";
import { describe, expect, it } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { assertCsrf, evaluateCsrf, type CsrfRequest } from "../../../server/utils/csrf";

const SITE = "https://shop.example";

function check(overrides: Partial<CsrfRequest> & { headers?: CsrfRequest["headers"] }) {
  return evaluateCsrf({
    method: "POST",
    path: "/api/v1/auth/logout",
    siteOrigin: SITE,
    ...overrides,
    headers: { "content-type": "application/json", "content-length": "2", ...overrides.headers },
  });
}

describe("evaluateCsrf", () => {
  it("passes same-origin JSON requests", () => {
    expect(check({ headers: { "sec-fetch-site": "same-origin" } })).toBeNull();
    expect(check({ headers: { origin: SITE } })).toBeNull();
    expect(check({ headers: { "sec-fetch-site": "none" } })).toBeNull();
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("rejects a cross-site Origin on %s", (method) => {
    expect(check({ method, headers: { origin: "https://evil.example" } })).toEqual({
      statusCode: 403,
      code: "csrf_rejected",
    });
  });

  it("rejects when neither Sec-Fetch-Site nor Origin is present", () => {
    expect(check({ headers: {} })).toEqual({ statusCode: 403, code: "csrf_rejected" });
  });

  it.each(["cross-site", "same-site", "bogus"])("rejects Sec-Fetch-Site %s", (value) => {
    expect(check({ headers: { "sec-fetch-site": value, origin: SITE } })).toEqual({
      statusCode: 403,
      code: "csrf_rejected",
    });
  });

  it("lets Sec-Fetch-Site take precedence over a mismatching Origin", () => {
    expect(check({ headers: { "sec-fetch-site": "same-origin", origin: "https://other.example" } })).toBeNull();
  });

  it("rejects Origin: null, malformed origins and look-alike hosts", () => {
    for (const origin of ["null", "not a url", "https://shop.example.evil.com", "http://shop.example"]) {
      expect(check({ headers: { origin } }), origin).not.toBeNull();
    }
  });

  it("guards DELETE like any other state-changing method", () => {
    expect(
      evaluateCsrf({ method: "DELETE", path: "/api/v1/addresses/1", siteOrigin: SITE, headers: {} }),
    ).toEqual({ statusCode: 403, code: "csrf_rejected" });
    expect(
      evaluateCsrf({
        method: "DELETE",
        path: "/api/v1/addresses/1",
        siteOrigin: SITE,
        headers: { "sec-fetch-site": "same-origin" },
      }),
    ).toBeNull();
  });

  it("rejects a body that is not JSON", () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", undefined]) {
      expect(
        check({ headers: { "sec-fetch-site": "same-origin", "content-type": type, "content-length": "5" } }),
        String(type),
      ).toEqual({ statusCode: 415, code: "unsupported_media_type" });
    }
    expect(
      check({ headers: { "sec-fetch-site": "same-origin", "content-type": "application/json; charset=utf-8" } }),
    ).toBeNull();
  });

  it("allows a bodyless request without a content type", () => {
    expect(
      evaluateCsrf({
        method: "DELETE",
        path: "/api/v1/x",
        siteOrigin: SITE,
        headers: { "sec-fetch-site": "same-origin", "content-length": "0" },
      }),
    ).toBeNull();
  });

  it("never blocks safe methods or non-API paths", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(evaluateCsrf({ method, path: "/api/v1/x", siteOrigin: SITE, headers: { origin: "https://evil.example" } })).toBeNull();
    }
    expect(evaluateCsrf({ method: "POST", path: "/shop", siteOrigin: SITE, headers: {} })).toBeNull();
    expect(evaluateCsrf({ method: "POST", path: "/api/health/live", siteOrigin: SITE, headers: {} })).toBeNull();
  });

  it("ignores cookies, so cached pages behave identically", () => {
    const headers = { "sec-fetch-site": "same-origin", cookie: "a=1" };
    expect(check({ headers })).toEqual(check({ headers: { "sec-fetch-site": "same-origin", cookie: "b=2" } }));
  });
});

describe("assertCsrf through the API error handler", () => {
  const handle = toWebHandler(
    (() => {
      const app = createApp({ onError: apiErrorHandler as never });
      app.use(eventHandler((event) => {
        assertCsrf(event, SITE);
        return { ok: true };
      }));
      return app;
    })(),
  );

  it("answers a cross-site POST with the standard error body", async () => {
    const response = await handle(
      new Request("http://x/api/v1/thing", {
        method: "POST",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      statusCode: 403,
      statusMessage: "Forbidden",
      data: { code: "csrf_rejected" },
    });
  });

  it("answers a non-JSON body with 415", async () => {
    const response = await handle(
      new Request("http://x/api/v1/thing", {
        method: "PUT",
        headers: { origin: SITE, "content-type": "text/plain" },
        body: "hello",
      }),
    );
    expect(response.status).toBe(415);
    expect((await response.json()).data.code).toBe("unsupported_media_type");
  });

  it("passes a same-origin JSON DELETE and any GET", async () => {
    const ok = await handle(new Request("http://x/api/v1/thing", { method: "DELETE", headers: { origin: SITE } }));
    expect(ok.status).toBe(200);
    const get = await handle(new Request("http://x/api/v1/thing", { headers: { origin: "https://evil.example" } }));
    expect(get.status).toBe(200);
    void createError;
  });
});

describe("the media upload route (binary body allowlist)", () => {
  const upload = (over: Partial<Parameters<typeof evaluateCsrf>[0]> = {}) =>
    evaluateCsrf({
      method: "POST",
      path: "/api/v1/admin/media?purpose=brand",
      siteOrigin: "https://shop.example",
      headers: { "sec-fetch-site": "same-origin", "content-type": "image/jpeg", "content-length": "1000" },
      ...over,
    });

  it("accepts a same-origin binary body on exactly that route", () => {
    expect(upload()).toBeNull();
  });

  it("keeps the origin check: a cross-site upload is 403", () => {
    expect(upload({ headers: { "sec-fetch-site": "cross-site", "content-type": "image/jpeg", "content-length": "1000" } })).toEqual({ statusCode: 403, code: "csrf_rejected" });
    expect(upload({ headers: { origin: "https://evil.example", "content-type": "image/jpeg", "content-length": "1000" } })).toEqual({ statusCode: 403, code: "csrf_rejected" });
    expect(upload({ headers: { "content-type": "image/jpeg", "content-length": "1000" } })).toEqual({ statusCode: 403, code: "csrf_rejected" });
  });

  it("does not loosen any other route or method", () => {
    const headers = { "sec-fetch-site": "same-origin", "content-type": "image/jpeg", "content-length": "1000" };
    expect(upload({ path: "/api/v1/admin/brands", headers })).toEqual({ statusCode: 415, code: "unsupported_media_type" });
    expect(upload({ path: "/api/v1/admin/media/123/file", headers })).toEqual({ statusCode: 415, code: "unsupported_media_type" });
    expect(upload({ path: "/api/v1/admin/mediax", headers })).toEqual({ statusCode: 415, code: "unsupported_media_type" });
    expect(upload({ method: "PUT", headers })).toEqual({ statusCode: 415, code: "unsupported_media_type" });
  });
});

describe("the catalog import preview and commit routes (multipart allowlist)", () => {
  const post = (over: Partial<Parameters<typeof evaluateCsrf>[0]> = {}) =>
    evaluateCsrf({
      method: "POST",
      path: "/api/v1/admin/catalog-import/preview",
      siteOrigin: "https://shop.example",
      headers: { "sec-fetch-site": "same-origin", "content-type": "multipart/form-data; boundary=x", "content-length": "1000" },
      ...over,
    });

  it("accepts a same-origin multipart body on exactly that route and method", () => {
    expect(post()).toBeNull();
    expect(post({ path: "/api/v1/admin/catalog-import/commit" })).toBeNull();
    expect(post({ path: "/api/v1/admin/catalog-import/template" })).toEqual({ statusCode: 415, code: "unsupported_media_type" });
    expect(post({ method: "PUT" })).toEqual({ statusCode: 415, code: "unsupported_media_type" });
  });

  it("keeps the origin check: a cross-site form post is 403 csrf_rejected", () => {
    const headers = { "sec-fetch-site": "cross-site", "content-type": "multipart/form-data; boundary=x", "content-length": "1000" };
    expect(post({ headers })).toEqual({ statusCode: 403, code: "csrf_rejected" });
  });
});
