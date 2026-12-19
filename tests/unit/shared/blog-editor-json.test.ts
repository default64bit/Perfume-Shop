// @vitest-environment node
import { describe, expect, it } from "vitest";
import { blogBodySchema } from "~~/shared/schemas/blog-body";
import { toBlogBodyDoc } from "~~/shared/utils/blog-editor-json";

const ID = "0b9f6a1e-3c1d-4b8e-9f0a-1a2b3c4d5e6f";
const doc = (...content: unknown[]) => ({ type: "doc", content });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const text = (value: string, marks?: unknown[]) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });

describe("toBlogBodyDoc", () => {
  it("returns null for an empty or all-blank document", () => {
    expect(toBlogBodyDoc(undefined)).toBeNull();
    expect(toBlogBodyDoc(doc({ type: "paragraph" }))).toBeNull();
    expect(toBlogBodyDoc(doc({ type: "paragraph" }, { type: "heading", attrs: { level: 2 } }))).toBeNull();
  });

  it("produces an AST the strict validator accepts", () => {
    const result = toBlogBodyDoc(
      doc(
        { type: "heading", attrs: { level: 2 }, content: [text("Title", [{ type: "bold" }])] },
        p(text("Plain "), text("bold", [{ type: "bold" }]), text(" link", [{ type: "link", attrs: { kind: "external", href: "https://example.com", perfumeId: null, path: null } }])),
        p(text("perfume", [{ type: "link", attrs: { kind: "perfume", perfumeId: ID, href: null, path: null } }]), text("shop", [{ type: "link", attrs: { kind: "shop", path: "/shop?available=1", href: null, perfumeId: null } }])),
        { type: "bulletList", content: [{ type: "listItem", content: [p(text("one"))] }] },
        { type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [p(text("one"))] }] },
        { type: "blockquote", content: [p(text("quote", [{ type: "italic" }]))] },
        { type: "articleImage", attrs: { mediaObjectId: ID, alt: "A bottle", caption: null } },
        { type: "perfumeCard", attrs: { perfumeId: ID } },
      ),
    );
    expect(blogBodySchema.safeParse(result).success).toBe(true);
    const heading = result!.content[0] as { content: Array<{ marks?: unknown }> };
    expect(heading.content[0]!.marks).toBeUndefined();
    expect(result!.content[6]).toEqual({ type: "articleImage", attrs: { mediaObjectId: ID, alt: "A bottle" } });
    expect(result!.content[4]).toEqual({ type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }] });
  });

  it("treats a kind-less pasted link as external and drops unusable links and unknown marks", () => {
    const result = toBlogBodyDoc(
      doc(p(text("a", [{ type: "link", attrs: { href: "https://example.com" } }]), text("b", [{ type: "link", attrs: { kind: "perfume", perfumeId: null } }]), text("c", [{ type: "underline" }]))),
    ) as { content: Array<{ content: Array<{ marks?: unknown[] }> }> };
    expect(result.content[0]!.content[0]!.marks).toEqual([{ type: "link", attrs: { kind: "external", href: "https://example.com" } }]);
    expect(result.content[0]!.content[1]!.marks).toBeUndefined();
    expect(result.content[0]!.content[2]!.marks).toBeUndefined();
  });

  it("drops unknown nodes, empty text and duplicate mark types", () => {
    const result = toBlogBodyDoc(doc({ type: "codeBlock" }, p(text(""), text("x", [{ type: "bold" }, { type: "bold" }])))) as { content: unknown[] };
    expect(result.content).toHaveLength(1);
    expect(blogBodySchema.safeParse(result).success).toBe(true);
    expect(JSON.stringify(result)).toContain('"marks":[{"type":"bold"}]');
  });

  it("keeps the document when it holds only a block without text, such as an image", () => {
    expect(toBlogBodyDoc(doc({ type: "articleImage", attrs: { mediaObjectId: ID, alt: "" } }))).not.toBeNull();
  });
});
