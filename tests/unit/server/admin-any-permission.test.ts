// @vitest-environment node
import { createApp, eventHandler, toWebHandler, type H3Event } from "h3";
import { describe, expect, it } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { requireAnyPermission } from "../../../server/utils/require-auth";
import type { ResolvedSession } from "../../../server/services/session.service";

const session = (over: Partial<ResolvedSession> = {}): ResolvedSession => ({
  sessionId: "s",
  userId: "u",
  isAdmin: true,
  permissions: [],
  givenName: null,
  familyName: null,
  ...over,
});

// Test-only route standing in for an options endpoint open to several permissions.
function call(resolved: ResolvedSession | null) {
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  app.use(
    "/api/v1/admin/options/brands",
    eventHandler(async (event) => {
      const actor = await requireAnyPermission(event, ["view-products", "manage-brands"], async (_e: H3Event) => resolved);
      return { actor: actor.userId, can: actor.has("manage-brands") };
    }),
  );
  return toWebHandler(app)(new Request("http://x/api/v1/admin/options/brands"));
}

describe("requireAnyPermission", () => {
  it("allows an admin holding any one of the keys", async () => {
    for (const key of ["view-products", "manage-brands"] as const) {
      const res = await call(session({ permissions: [key] }));
      expect(res.status, key).toBe(200);
    }
  });

  it("answers 403 forbidden for an admin holding none of the keys", async () => {
    const res = await call(session({ permissions: ["view-users"] }));
    expect(res.status).toBe(403);
    expect((await res.json()).data.code).toBe("forbidden");
  });

  it("answers 403 for a non-admin and 401 for no session", async () => {
    expect((await call(session({ isAdmin: false, permissions: ["view-products"] }))).status).toBe(403);
    const res = await call(null);
    expect(res.status).toBe(401);
    expect((await res.json()).data.code).toBe("unauthenticated");
  });
});
