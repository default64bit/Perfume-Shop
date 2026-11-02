// @vitest-environment node
import { createApp, eventHandler, toWebHandler, type H3Event } from "h3";
import { describe, expect, it } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { requirePermission } from "../../../server/utils/require-auth";
import type { ResolvedSession } from "../../../server/services/session.service";

const session = (over: Partial<ResolvedSession> = {}): ResolvedSession => ({
  sessionId: "s",
  userId: "u",
  isAdmin: true,
  isSuper: false,
  permissions: ["view-users"],
  givenName: null,
  familyName: null,
  ...over,
});

// A test-only admin route: no admin feature endpoint exists yet, so this stands in for one.
function adminApi(resolved: ResolvedSession | null) {
  const app = createApp({
    onError: async (error, event) => {
      await apiErrorHandler(error, event);
    },
  });
  app.use(
    "/api/v1/admin/users",
    eventHandler(async (event) => {
      const actor = await requirePermission(event, "view-users", async (_e: H3Event) => resolved);
      return { users: [], actor: actor.userId };
    }),
  );
  return toWebHandler(app);
}
const call = (resolved: ResolvedSession | null) => adminApi(resolved)(new Request("http://x/api/v1/admin/users"));

describe("admin API guard (test-only route)", () => {
  it("answers 401 unauthenticated, with the standard body and no data, for no or expired sessions", async () => {
    const res = await call(null);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toMatchObject({ statusCode: 401, data: { code: "unauthenticated" } });
    expect(JSON.stringify(body)).not.toContain("users");
  });

  it("answers 403 forbidden to a signed-in user who is not an admin", async () => {
    const res = await call(session({ isAdmin: false, permissions: [] }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ statusCode: 403, data: { code: "forbidden" } });
  });

  it("answers 403 forbidden to an admin lacking the permission, never a 404", async () => {
    const res = await call(session({ permissions: ["view-orders"] }));
    expect(res.status).toBe(403);
    expect((await res.json()).data.code).toBe("forbidden");
  });

  it("lets an admin with the permission through", async () => {
    const res = await call(session());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ users: [], actor: "u" });
  });
});
