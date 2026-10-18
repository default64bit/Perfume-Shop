// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifyAdminFailure, shouldRetryRequest } from "~~/shared/utils/admin-errors";

const failure = (status: number, url = "/api/v1/admin/users", code = "x") => ({
  status,
  request: url,
  data: { data: { code } },
  response: { url },
});

describe("classifyAdminFailure", () => {
  it("treats a 401 from an admin endpoint as the session ending", () => {
    expect(classifyAdminFailure(failure(401, "/api/v1/admin/users", "unauthenticated"))).toBe("session-ended");
  });

  it("treats a 403 from an admin endpoint as lost permission", () => {
    expect(classifyAdminFailure(failure(403, "/api/v1/admin/brands", "forbidden"))).toBe("forbidden");
  });

  it("reads the url from the request or the response, with an origin or a query", () => {
    expect(classifyAdminFailure({ status: 401, request: "https://shop.test/api/v1/admin/x?page=2" })).toBe("session-ended");
    expect(classifyAdminFailure({ status: 403, response: { url: "http://localhost:3000/api/v1/admin/x" } })).toBe("forbidden");
  });

  it("ignores other statuses, other endpoints and non-errors", () => {
    expect(classifyAdminFailure(failure(500))).toBeNull();
    expect(classifyAdminFailure(failure(404))).toBeNull();
    expect(classifyAdminFailure(failure(401, "/api/v1/wallet"))).toBeNull();
    expect(classifyAdminFailure(failure(401, "/api/v1/administrator"))).toBeNull();
    expect(classifyAdminFailure(new Error("boom"))).toBeNull();
    expect(classifyAdminFailure(undefined)).toBeNull();
  });
});

describe("shouldRetryRequest", () => {
  it("never retries a 401 or 403 (no automatic requests after the session ended)", () => {
    expect(shouldRetryRequest(0, failure(401))).toBe(false);
    expect(shouldRetryRequest(0, failure(403))).toBe(false);
  });

  it("never retries any client error, and retries a transient failure at most once", () => {
    expect(shouldRetryRequest(0, failure(422))).toBe(false);
    expect(shouldRetryRequest(0, failure(503))).toBe(true);
    expect(shouldRetryRequest(1, failure(503))).toBe(false);
  });
});
