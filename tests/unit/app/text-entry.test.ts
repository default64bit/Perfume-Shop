import { describe, expect, it } from "vitest";
import { isTextEntry } from "~/utils/text-entry";

const input = (type: string, attrs: Record<string, string> = {}) => {
  const element = document.createElement("input");
  element.type = type;
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
};

describe("isTextEntry (the on-screen keyboard signal)", () => {
  it.each(["text", "search", "email", "tel", "url", "password", "number"])("is true for an editable %s input", (type) => {
    expect(isTextEntry(input(type))).toBe(true);
  });

  it.each(["checkbox", "radio", "range", "button", "submit", "file", "color"])("is false for a %s input", (type) => {
    expect(isTextEntry(input(type))).toBe(false);
  });

  it("is false for a read-only or disabled field", () => {
    expect(isTextEntry(input("text", { readonly: "" }))).toBe(false);
    expect(isTextEntry(input("text", { disabled: "" }))).toBe(false);
    const area = document.createElement("textarea");
    area.readOnly = true;
    expect(isTextEntry(area)).toBe(false);
  });

  it("is true for a textarea and false for nothing, a button or a link", () => {
    expect(isTextEntry(document.createElement("textarea"))).toBe(true);
    expect(isTextEntry(null)).toBe(false);
    expect(isTextEntry(document.createElement("button"))).toBe(false);
    expect(isTextEntry(document.createElement("a"))).toBe(false);
  });
});
