// @vitest-environment node
import { createApp, eventHandler, toWebHandler, type H3Event } from "h3";
import { describe, expect, it } from "vitest";
import { enforceAdminGate } from "../../../server/utils/admin-gate";
import type { ResolvedSession } from "../../../server/services/session.service";

const session = (over: Partial<ResolvedSession> = {}): ResolvedSession => ({
  sessionId: "s",
  userId: "u",
  isAdmin: true,
  isSuper: false,
  permissions: [],
  givenName: null,
  familyName: null,
  ...over,
});

// A sentinel stands in for the storefront renderer: the gate either lets the request through or throws 404.
function gateApp(resolve: (event: H3Event) => Promise<ResolvedSession | null>) {
  const app = createApp();
  app.use(eventHandler((event) => enforceAdminGate(event, resolve)));
  app.use(eventHandler(() => "ADMIN PAGE"));
  return toWebHandler(app);
}
const get = (handler: ReturnType<typeof gateApp>, path: string) => handler(new Request(`http://x${path}`));

const PATHS = ["/admin", "/en/admin", "/Admin/", "/ADMIN", "/en/admin/", "/EN/ADMIN/products", "/admin/orders"];

describe("admin gate matrix", () => {
  const denied: [string, ResolvedSession | null][] = [
    ["a guest", null],
    ["a normal user", session({ isAdmin: false })],
    // Disabled, idle-expired, absolute-expired and revoked sessions all resolve to null.
    ["a disabled / expired / revoked session", null],
  ];

  for (const [who, resolved] of denied) {
    it.each(PATHS)(`answers ${who} on %s with 404, no redirect, private and noindex`, async (path) => {
      const res = await get(gateApp(async () => resolved), path);
      expect(res.status).toBe(404);
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("x-robots-tag")).toBe("noindex");
      expect(await res.text()).not.toContain("ADMIN PAGE");
    });
  }

  it.each(PATHS)("lets an enabled admin through on %s (the page permission is not checked here)", async (path) => {
    const res = await get(gateApp(async () => session({ permissions: [] })), path);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ADMIN PAGE");
  });

  it("ignores non-admin addresses without resolving a session", async () => {
    let resolved = 0;
    const handler = gateApp(async () => {
      resolved += 1;
      return null;
    });
    for (const path of ["/", "/shop", "/administrator", "/api/v1/admin/x", "/en/shop/admin"]) {
      expect((await get(handler, path)).status).toBe(200);
    }
    expect(resolved).toBe(0);
  });
});
