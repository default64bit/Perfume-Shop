// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  accountDisabled,
  duplicateCode,
  duplicateName,
  fieldLocked,
  forbiddenSection,
  idempotencyConflict,
  inUse,
  insufficientFunds,
  invalidTransition,
  lastRole,
  limitBelowUsage,
  mediaInvalid,
  ownAccount,
  ownReview,
  ownWallet,
  permissionPrerequisites,
  phoneInUse,
  publicationInvalid,
  slugTaken,
  superRequired,
  superRoleProtected,
  staleVersion,
} from "../../../server/utils/domain-errors";
import { toApiErrorBody } from "../../../server/utils/api-error";

describe("admin business errors", () => {
  const cases: Array<[string, ReturnType<typeof inUse>, number, string]> = [
    ["in_use", inUse(), 409, "in_use"],
    ["duplicate_name", duplicateName("nameEn"), 409, "duplicate_name"],
    ["forbidden_section", forbiddenSection(["prices"]), 403, "forbidden_section"],
    ["slug_taken", slugTaken(), 409, "slug_taken"],
    ["invalid_transition", invalidTransition(), 409, "invalid_transition"],
    ["stale_version", staleVersion({ id: "p1" }), 409, "stale_version"],
    ["publication_invalid", publicationInvalid(["prices"], { prices: ["required"] }), 422, "publication_invalid"],
    ["media_invalid", mediaInvalid(), 422, "media_invalid"],
    ["own_review", ownReview(), 403, "own_review"],
    ["own_wallet", ownWallet(), 403, "own_wallet"],
    ["insufficient_funds", insufficientFunds(300000), 422, "insufficient_funds"],
    ["idempotency_conflict", idempotencyConflict(), 409, "idempotency_conflict"],
    ["duplicate_code", duplicateCode(), 409, "duplicate_code"],
    ["limit_below_usage", limitBelowUsage(12), 422, "limit_below_usage"],
    ["field_locked", fieldLocked(["code"]), 409, "field_locked"],
    ["super_role_protected", superRoleProtected(), 409, "super_role_protected"],
    ["permission_prerequisites", permissionPrerequisites([{ key: "manage-roles", needs: "view-roles" }]), 422, "permission_prerequisites"],
    ["own_account", ownAccount(), 403, "own_account"],
    ["super_required", superRequired(), 403, "super_required"],
    ["phone_in_use", phoneInUse("0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"), 409, "phone_in_use"],
    ["last_role", lastRole(), 422, "last_role"],
    ["account_disabled", accountDisabled(), 409, "account_disabled"],
  ];

  for (const [name, error, status, code] of cases) {
    it(`${name} is ${status} with its stable code in the standard body`, () => {
      const body = toApiErrorBody(error);
      expect(body.statusCode).toBe(status);
      expect(body.data.code).toBe(code);
    });
  }

  it("duplicate_name identifies the field", () => {
    expect(toApiErrorBody(duplicateName("nameEn")).data.fieldErrors).toEqual({ nameEn: ["duplicate_name"] });
  });

  it("forbidden_section names the sections", () => {
    expect(toApiErrorBody(forbiddenSection(["prices", "images"])).data.sections).toEqual(["prices", "images"]);
  });

  it("publication_invalid carries the missing keys and field errors", () => {
    const body = toApiErrorBody(publicationInvalid(["prices", "images"], { prices: ["required"] }));
    expect(body.data.missing).toEqual(["prices", "images"]);
    expect(body.data.fieldErrors).toEqual({ prices: ["required"] });
  });

  it("stale_version returns the current document", () => {
    expect(toApiErrorBody(staleVersion({ id: "p1", updatedAt: "t" })).data.current).toEqual({ id: "p1", updatedAt: "t" });
  });

  it("insufficient_funds carries the available Toman in the body", () => {
    expect(toApiErrorBody(insufficientFunds(300000)).data.availableToman).toBe(300000);
    expect(toApiErrorBody(insufficientFunds(0)).data.availableToman).toBe(0);
  });

  it("duplicate_code identifies the code field", () => {
    expect(toApiErrorBody(duplicateCode()).data.fieldErrors).toEqual({ code: ["duplicate_code"] });
  });

  it("limit_below_usage carries the current usage", () => {
    expect(toApiErrorBody(limitBelowUsage(12)).data.usedCount).toBe(12);
    expect(toApiErrorBody(limitBelowUsage(0)).data.usedCount).toBe(0);
  });

  it("field_locked names each locked field", () => {
    expect(toApiErrorBody(fieldLocked(["code", "percentage"])).data.fieldErrors).toEqual({ code: ["field_locked"], percentage: ["field_locked"] });
  });

  it("permission_prerequisites lists the missing key and need pairs", () => {
    const missing = [{ key: "manage-product-prices", needs: "edit-products" }, { key: "edit-products", needs: "view-products" }];
    expect(toApiErrorBody(permissionPrerequisites(missing)).data.missing).toEqual(missing);
  });

  it("phone_in_use carries the existing account's id, and only a real id", () => {
    const id = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
    expect(toApiErrorBody(phoneInUse(id)).data.userId).toBe(id);
    expect(toApiErrorBody(phoneInUse("not an id; DROP")).data.userId).toBeUndefined();
  });

  it("in_use carries the member count of a role, and stays bare without one", () => {
    expect(toApiErrorBody(inUse(2)).data.memberCount).toBe(2);
    expect(toApiErrorBody(inUse()).data.memberCount).toBeUndefined();
  });
});
