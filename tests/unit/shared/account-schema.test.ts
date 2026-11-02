// @vitest-environment node
import { describe, expect, it } from "vitest";
import { accountUpdateSchema, personNameSchema } from "~~/shared/schemas/account";

const parse = (value: unknown) => personNameSchema.safeParse(value);
const issues = (value: unknown) => {
  const result = parse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe("personNameSchema", () => {
  it("trims and collapses inner whitespace to single spaces", () => {
    expect(parse("  Sara   Ann   ").data).toBe("Sara Ann");
    expect(parse("Mary　Jane").data).toBe("Mary Jane");
  });

  it("accepts any script, keeping the Persian zero-width non-joiner and emoji-free punctuation", () => {
    for (const name of ["Sara", "سارا", "نیم‌فاصله", "Zoë", "李雷", "Åse O'Neil-Smith", "Ольга"]) {
      expect(parse(name).data, name).toBe(name);
    }
  });

  it("accepts one character and exactly 50 characters, counting characters not UTF-16 units", () => {
    expect(parse("a").success).toBe(true);
    expect(parse("a".repeat(50)).success).toBe(true);
    expect(parse("س".repeat(50)).success).toBe(true);
    // 50 astral characters are 100 UTF-16 units but 50 characters.
    expect(parse("𠮷".repeat(50)).success).toBe(true);
    expect(issues("a".repeat(51))).toEqual(["too_long"]);
    expect(issues("𠮷".repeat(51))).toEqual(["too_long"]);
  });

  it("measures the length after trimming and collapsing", () => {
    expect(parse(`${" ".repeat(10)}${"a".repeat(50)}${" ".repeat(10)}`).success).toBe(true);
    expect(parse(`${"a".repeat(25)}${" ".repeat(30)}${"b".repeat(24)}`).data).toBe(`${"a".repeat(25)} ${"b".repeat(24)}`);
  });

  it.each(["", "   ", " 　", "‌"])("rejects blank value %j as required", (value) => {
    // A lone zero-width non-joiner is not whitespace; only visibly empty values are blank.
    if (value === "‌") expect(parse(value).success).toBe(true);
    else expect(issues(value)).toEqual(["required"]);
  });

  it.each(["Sa\u0000ra", "Sa\u0007ra", "Sa\nra", "Sa\tra", "Sa\rra", "Sa\u007fra", "\u0085Sara"])("rejects control characters in %j", (value) => {
    expect(issues(value)).toEqual(["control_characters"]);
  });

  it("rejects a missing value as required and other non-strings as invalid", () => {
    expect(issues(undefined)).toEqual(["required"]);
    for (const value of [null, 5, {}, ["a"]]) expect(issues(value), String(value)).toEqual(["invalid"]);
  });
});

describe("accountUpdateSchema", () => {
  it("needs both names and returns them cleaned", () => {
    expect(accountUpdateSchema.parse({ givenName: " Sara ", familyName: "Ahmadi  Nia" })).toEqual({ givenName: "Sara", familyName: "Ahmadi Nia" });
  });

  it("names the failing field for a blank, missing or too long value", () => {
    const result = accountUpdateSchema.safeParse({ givenName: "   ", familyName: "a".repeat(51) });
    expect(result.success).toBe(false);
    const fields = Object.fromEntries(result.error!.issues.map((issue) => [issue.path.join("."), issue.message]));
    expect(fields).toEqual({ givenName: "required", familyName: "too_long" });
    const missing = accountUpdateSchema.safeParse({ givenName: "Sara" });
    expect(missing.success).toBe(false);
    expect(missing.error!.issues.map((issue) => issue.path.join("."))).toEqual(["familyName"]);
  });

  it("accepts only the two names: any other key, such as the phone or the user id, is refused", () => {
    for (const extra of [{ phone: "+989121112233" }, { userId: "someone" }, { id: "x" }, { isAdmin: true }]) {
      expect(accountUpdateSchema.safeParse({ givenName: "Sara", familyName: "Ahmadi", ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
  });
});
