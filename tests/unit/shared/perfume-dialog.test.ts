import { describe, expect, it } from "vitest";
import {
  dialogHistoryState,
  isPlainPrimaryClick,
  isSafeBackground,
  localeOfPath,
  perfumeSlugOfPath,
  readDialogState,
  withLocale,
} from "~~/shared/utils/perfume-dialog";

const TOKEN = "11111111-1111-4111-8111-111111111111";
const entry = (over: Record<string, unknown> = {}) => ({ tok: TOKEN, bg: "/shop?gender=women", depth: 1, opener: "oud-royal", ...over });

describe("readDialogState", () => {
  it("accepts an entry minted by this page load", () => {
    expect(readDialogState(entry(), TOKEN)).toEqual({ tok: TOKEN, bg: "/shop?gender=women", depth: 1, opener: "oud-royal" });
  });

  it("ignores the router's own bookkeeping keys next to ours", () => {
    const raw = { ...entry(), back: "/shop", current: "/perfume/oud-royal", forward: null, position: 3, scroll: { left: 0, top: 480 } };
    expect(readDialogState(raw, TOKEN)).toEqual({ tok: TOKEN, bg: "/shop?gender=women", depth: 1, opener: "oud-royal" });
  });

  it("is no dialog after a refresh, a pasted link or a new tab: the token differs or there is none", () => {
    expect(readDialogState(entry({ tok: "22222222-2222-4222-8222-222222222222" }), TOKEN)).toBeNull();
    expect(readDialogState(entry(), null)).toBeNull();
    expect(readDialogState(null, TOKEN)).toBeNull();
    expect(readDialogState(undefined, TOKEN)).toBeNull();
    expect(readDialogState({ position: 1 }, TOKEN)).toBeNull();
  });

  it("rejects a background that is not a same-origin path", () => {
    for (const bg of ["https://evil.example/shop", "//evil.example/shop", "shop", "", "/shop\\..", 5, null]) {
      expect(readDialogState(entry({ bg }), TOKEN)).toBeNull();
    }
  });

  it("rejects a depth that is not a positive whole number", () => {
    for (const depth of [0, -1, 1.5, "1", null, Number.NaN, 1000]) expect(readDialogState(entry({ depth }), TOKEN)).toBeNull();
  });

  it("treats a missing or non-text opener as none", () => {
    expect(readDialogState(entry({ opener: undefined }), TOKEN)?.opener).toBeNull();
    expect(readDialogState(entry({ opener: 5 }), TOKEN)?.opener).toBeNull();
  });
});

describe("dialogHistoryState", () => {
  it("writes the four fields the reader expects", () => {
    const written = dialogHistoryState({ token: TOKEN, background: "/en/shop?sort=oldest", depth: 1, opener: "x" });
    expect(written).toEqual({ tok: TOKEN, bg: "/en/shop?sort=oldest", depth: 1, opener: "x" });
    expect(readDialogState(written, TOKEN)).toEqual(written);
  });
});

describe("isSafeBackground", () => {
  it("allows a path with a query and refuses anything that could leave the site", () => {
    expect(isSafeBackground("/shop")).toBe(true);
    expect(isSafeBackground("/en/shop?brand=a&brand=b")).toBe(true);
    for (const bad of ["", "shop", "//x", "/\\x", "http://x", "javascript:alert(1)", `/${"a".repeat(3000)}`]) expect(isSafeBackground(bad)).toBe(false);
  });
});

describe("perfumeSlugOfPath", () => {
  it("reads the slug from the Persian and English perfume paths, ignoring query and hash", () => {
    expect(perfumeSlugOfPath("/perfume/oud-royal")).toBe("oud-royal");
    expect(perfumeSlugOfPath("/en/perfume/oud-royal")).toBe("oud-royal");
    expect(perfumeSlugOfPath("/en/perfume/oud-royal?x=1#top")).toBe("oud-royal");
    expect(perfumeSlugOfPath("/perfume/oud-royal/")).toBe("oud-royal");
  });
  it("is null for any other path", () => {
    for (const path of ["/shop", "/en/shop", "/", "/perfume", "/perfume/", "/en/perfume", "/about/perfume/x", "/perfume/a/b"]) expect(perfumeSlugOfPath(path)).toBeNull();
  });
});

describe("locale of a path", () => {
  it("is English under /en and Persian otherwise", () => {
    expect(localeOfPath("/en")).toBe("en");
    expect(localeOfPath("/en/shop")).toBe("en");
    expect(localeOfPath("/shop")).toBe("fa");
    expect(localeOfPath("/entrance")).toBe("fa");
  });
  it("moves a path (with its query) to the other locale", () => {
    expect(withLocale("/shop?gender=men", "en")).toBe("/en/shop?gender=men");
    expect(withLocale("/en/shop?gender=men", "fa")).toBe("/shop?gender=men");
    expect(withLocale("/en/perfume/x", "en")).toBe("/en/perfume/x");
    expect(withLocale("/en", "fa")).toBe("/");
  });
});

describe("isPlainPrimaryClick", () => {
  const click = (over: Partial<Record<string, unknown>> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...over });
  it("is true only for an unmodified left click", () => {
    expect(isPlainPrimaryClick(click())).toBe(true);
  });
  it("is false for middle or right clicks, any modifier or a prevented event", () => {
    for (const over of [{ button: 1 }, { button: 2 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
      expect(isPlainPrimaryClick(click(over) as never)).toBe(false);
    }
  });
});
