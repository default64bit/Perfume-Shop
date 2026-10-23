// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  duplicateName,
  forbiddenSection,
  idempotencyConflict,
  inUse,
  insufficientFunds,
  invalidTransition,
  mediaInvalid,
  ownReview,
  ownWallet,
  publicationInvalid,
  slugTaken,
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
});
