import { describe, expect, it, vi } from "vitest";
import { createAccountIntentHandler, isUnauthenticatedError } from "~/utils/account-intent";
import { parseStoredIntent } from "~~/shared/utils/sign-in-intent";

const intent = (returnPath = "/profile") => ({ kind: "account" as const, payload: null, returnPath, createdAt: Date.now() });

describe("account sign-in intent", () => {
  it("is a known intent kind that survives the sessionStorage round trip", () => {
    const stored = JSON.stringify(intent("/en/profile"));
    expect(parseStoredIntent(stored, Date.now())).toMatchObject({ kind: "account", returnPath: "/en/profile" });
  });

  it("refreshes the account for whoever signed in and never saves anything itself", async () => {
    const refresh = vi.fn();
    const navigate = vi.fn();
    await createAccountIntentHandler({ refresh, navigate, currentPath: () => "/profile", fallback: "/" })(intent("/profile"));
    expect(refresh).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("returns to the profile when sign-in happened elsewhere (the sign-in page)", async () => {
    const navigate = vi.fn();
    await createAccountIntentHandler({ refresh: vi.fn(), navigate, currentPath: () => "/sign-in", fallback: "/" })(intent("/en/profile"));
    expect(navigate).toHaveBeenCalledWith("/en/profile");
  });

  it("refuses an unsafe return path and falls back", async () => {
    const navigate = vi.fn();
    await createAccountIntentHandler({ refresh: vi.fn(), navigate, currentPath: () => "/sign-in", fallback: "/home" })(intent("//evil.example"));
    expect(navigate).toHaveBeenCalledWith("/home");
  });
});

describe("isUnauthenticatedError", () => {
  it("is true only for a 401 carrying the unauthenticated code", () => {
    expect(isUnauthenticatedError({ statusCode: 401, data: { data: { code: "unauthenticated" } } })).toBe(true);
    expect(isUnauthenticatedError({ status: 401, data: { data: { code: "unauthenticated" } } })).toBe(true);
    expect(isUnauthenticatedError({ statusCode: 401, data: { data: { code: "other" } } })).toBe(false);
    expect(isUnauthenticatedError({ statusCode: 403, data: { data: { code: "unauthenticated" } } })).toBe(false);
    expect(isUnauthenticatedError({ statusCode: 400 })).toBe(false);
    expect(isUnauthenticatedError(null)).toBe(false);
  });
});
