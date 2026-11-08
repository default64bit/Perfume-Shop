// @vitest-environment node
import { createApp, eventHandler, toWebHandler, type H3Event } from "h3";
import { describe, expect, it } from "vitest";
import { adminManifestResponse, adminWorkerResponse } from "../../../server/utils/admin-pwa-handlers";
import { enforceAdminGate } from "../../../server/utils/admin-gate";
import type { ResolvedSession } from "../../../server/services/session.service";

// The routes sit behind the real admin gate: a sentinel resolver stands in for the session store.
function app(session: ResolvedSession | null) {
  const h3 = createApp();
  h3.use(eventHandler((event) => enforceAdminGate(event, async () => session)));
  h3.use("/admin/manifest.webmanifest", eventHandler((event: H3Event) => adminManifestResponse(event, "fa")));
  h3.use("/en/admin/manifest.webmanifest", eventHandler((event: H3Event) => adminManifestResponse(event, "en")));
  h3.use("/admin/sw.js", eventHandler((event: H3Event) => adminWorkerResponse(event, "fa", "// worker")));
  h3.use("/en/admin/sw.js", eventHandler((event: H3Event) => adminWorkerResponse(event, "en", "// worker")));
  return toWebHandler(h3);
}
const admin = { sessionId: "s", userId: "u", isAdmin: true, isSuper: false, permissions: [], givenName: null, familyName: null } satisfies ResolvedSession;
const PATHS = ["/admin/manifest.webmanifest", "/en/admin/manifest.webmanifest", "/admin/sw.js", "/en/admin/sw.js"];

describe("manifest and worker routes", () => {
  it.each(PATHS)("answer a signed-out visitor on %s with the plain 404", async (path) => {
    const res = await app(null)(new Request(`http://x${path}`));
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("serves the Persian manifest to an admin as private, uncached JSON", async () => {
    const res = await app(admin)(new Request("http://x/admin/manifest.webmanifest"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect((await res.json()).scope).toBe("/admin");
  });

  it("serves the English manifest under /en/admin", async () => {
    const res = await app(admin)(new Request("http://x/en/admin/manifest.webmanifest"));
    expect((await res.json()).scope).toBe("/en/admin");
  });

  it.each([
    ["/admin/sw.js", "/admin"],
    ["/en/admin/sw.js", "/en/admin"],
  ])("serves %s as JavaScript allowed on scope %s", async (path, scope) => {
    const res = await app(admin)(new Request(`http://x${path}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/javascript");
    expect(res.headers.get("service-worker-allowed")).toBe(scope);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
