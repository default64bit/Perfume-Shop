// @vitest-environment node
import { createApp, eventHandler, setResponseHeader, setResponseStatus, toWebHandler } from "h3";
import { describe, expect, it } from "vitest";
import {
  PRIVATE_CACHE_CONTROL,
  PUBLIC_API_CACHE_CONTROL,
  apiCacheControlFor,
  isPrivatePagePath,
  isSharedCachedPagePath,
} from "../../../shared/utils/route-rules";
import { isAdminAddress } from "../../../shared/utils/admin-access";
import { applyHttpPolicy } from "../../../server/utils/http-policy";
import { attachRequestId } from "../../../server/utils/request-id";

function appWith(handler: Parameters<typeof eventHandler>[0]) {
  const app = createApp({
    onBeforeResponse: (event) => applyHttpPolicy(event, { apiCacheControlFor, isSharedCachedPagePath, isPrivatePagePath: (path) => isPrivatePagePath(path) || isAdminAddress(path) }),
  });
  app.use(eventHandler((event) => {
    attachRequestId(event);
    return handler(event);
  }));
  return toWebHandler(app);
}

describe("http policy for private pages", () => {
  it("forces private, no-store on a private page whose renderer set no-cache (the admin 404 case)", async () => {
    const res = await appWith((event) => {
      setResponseStatus(event, 404);
      setResponseHeader(event, "cache-control", "no-cache");
      return "not found";
    })(new Request("http://x/en/admin/products"));
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("covers every private page class in both locales", async () => {
    for (const path of ["/cart", "/en/checkout/pay", "/profile", "/en/profile/wallet", "/sign-in", "/admin", "/EN/ADMIN/"]) {
      const res = await appWith((event) => {
        setResponseHeader(event, "cache-control", "public, max-age=60");
        return "";
      })(new Request(`http://x${path}`));
      expect(res.headers.get("cache-control"), path).toBe(PRIVATE_CACHE_CONTROL);
    }
  });

  it("does not touch a shared-cached page or an ordinary asset", async () => {
    const page = await appWith((event) => {
      setResponseHeader(event, "cache-control", "s-maxage=60");
      return "";
    })(new Request("http://x/en"));
    expect(page.headers.get("cache-control")).toBe("s-maxage=60");
    const asset = await appWith((event) => {
      setResponseHeader(event, "cache-control", "public, max-age=31536000, immutable");
      return "";
    })(new Request("http://x/_nuxt/entry.js"));
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });
});

describe("http policy", () => {
  it("forces private, no-store on an /api/v1 response that set nothing", async () => {
    const res = await appWith(() => ({ ok: true }))(new Request("http://x/api/v1/orders"));
    expect(res.headers.get("cache-control")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("overrides a handler that tried to make a private API response public", async () => {
    const res = await appWith((event) => {
      setResponseHeader(event, "cache-control", "public, max-age=3600");
      return {};
    })(new Request("http://x/api/v1/wallet"));
    expect(res.headers.get("cache-control")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("lets an allowlisted read carry the public policy", async () => {
    const res = await appWith(() => ({}))(new Request("http://x/api/v1/public/site-info"));
    expect(res.headers.get("cache-control")).toBe(PUBLIC_API_CACHE_CONTROL);
  });

  it("never caches an allowlisted read that failed", async () => {
    const res = await appWith((event) => {
      setResponseStatus(event, 500);
      return {};
    })(new Request("http://x/api/v1/public/site-info"));
    expect(res.headers.get("cache-control")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("strips Set-Cookie and Vary: cookie from shared-cached pages", async () => {
    const res = await appWith((event) => {
      setResponseHeader(event, "set-cookie", "visitor=1; Path=/");
      setResponseHeader(event, "vary", "Cookie, Accept-Encoding");
      return "<html></html>";
    })(new Request("http://x/en/shop", { headers: { cookie: "a=1" } }));
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("vary")).toBe("Accept-Encoding");
  });

  it("returns identical bytes for different cookies on a cached page", async () => {
    const handle = appWith(() => "<html>same</html>");
    const a = await (await handle(new Request("http://x/about", { headers: { cookie: "a=1" } }))).text();
    const b = await (await handle(new Request("http://x/about", { headers: { cookie: "b=2" } }))).text();
    expect(a).toBe(b);
  });

  it("leaves private pages alone (their rule headers come from routeRules)", async () => {
    const res = await appWith((event) => {
      setResponseHeader(event, "set-cookie", "session=1");
      return "<html></html>";
    })(new Request("http://x/cart"));
    expect(res.headers.get("set-cookie")).toBe("session=1");
  });

  it("puts X-Request-Id on every response", async () => {
    const res = await appWith(() => "ok")(new Request("http://x/anything"));
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });
});
