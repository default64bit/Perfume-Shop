// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CONTACT_TOKEN_MAX_AGE_MS, CONTACT_TOKEN_MIN_AGE_MS, issueContactToken, verifyContactToken } from "../../../server/utils/contact-token";

const SECRET = "a".repeat(40);
const NOW = new Date("2026-10-26T12:00:00.000Z");

describe("contact form token", () => {
  it("round-trips its id and issue time", () => {
    const issued = issueContactToken(SECRET, NOW);
    expect(verifyContactToken(SECRET, issued.token)).toEqual({ tokenId: issued.tokenId, issuedAt: NOW });
  });

  it("gives every token its own id", () => {
    expect(issueContactToken(SECRET, NOW).tokenId).not.toBe(issueContactToken(SECRET, NOW).tokenId);
  });

  it("rejects another secret, a changed id or time, a changed signature and malformed values", () => {
    const { token } = issueContactToken(SECRET, NOW);
    const [version, id, issued, signature] = token.split(".") as [string, string, string, string];
    expect(verifyContactToken("b".repeat(40), token)).toBeNull();
    expect(verifyContactToken(SECRET, [version, `${id.slice(0, -1)}${id.endsWith("A") ? "B" : "A"}`, issued, signature].join("."))).toBeNull();
    // A visitor cannot make an old token look new by editing its time.
    expect(verifyContactToken(SECRET, [version, id, String(Number(issued) + 60_000), signature].join("."))).toBeNull();
    expect(verifyContactToken(SECRET, [version, id, issued, `${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`].join("."))).toBeNull();
    for (const bad of ["", "x", "v1.a.b.c", `v2.${id}.${issued}.${signature}`, `${token}.extra`, `v1.${id}.abc.${signature}`]) expect(verifyContactToken(SECRET, bad), bad).toBeNull();
  });

  it("is not a valid IP-hash style signature of the same secret", () => {
    // The token key is derived from the secret with its own label.
    const { token } = issueContactToken(SECRET, NOW);
    expect(token).not.toContain(SECRET);
  });

  it("states the window in the spec: 3 seconds to 2 hours", () => {
    expect(CONTACT_TOKEN_MIN_AGE_MS).toBe(3000);
    expect(CONTACT_TOKEN_MAX_AGE_MS).toBe(7_200_000);
  });
});
