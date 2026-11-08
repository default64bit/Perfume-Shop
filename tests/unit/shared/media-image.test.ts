import { describe, expect, it } from "vitest";
import { isMediaObjectKey, mediaImageSrc, mediaImageUrl, mediaObjectKeyOf } from "../../../shared/utils/media-image";

const BASE = "https://media.example.com/perfume-public";

describe("mediaObjectKeyOf", () => {
  it("reads the key of a public media URL, with or without a trailing slash on the base", () => {
    expect(mediaObjectKeyOf(`${BASE}/images/0b6f0c1e-1d2a-4c55-9a40-0d6e2f1c2a11.jpg`, BASE)).toBe("images/0b6f0c1e-1d2a-4c55-9a40-0d6e2f1c2a11.jpg");
    expect(mediaObjectKeyOf(`${BASE}/images/a.webp`, `${BASE}/`)).toBe("images/a.webp");
  });

  it("leaves every other source alone: another origin, a blob preview, a site asset, no base", () => {
    expect(mediaObjectKeyOf("https://elsewhere.example/perfume-public/images/a.jpg", BASE)).toBeNull();
    expect(mediaObjectKeyOf("blob:https://shop.example/1234", BASE)).toBeNull();
    expect(mediaObjectKeyOf("/images/404.png", BASE)).toBeNull();
    expect(mediaObjectKeyOf(`${BASE}/images/a.jpg`, "")).toBeNull();
  });

  it("refuses a key that could leave the public namespace or is not an image", () => {
    expect(mediaObjectKeyOf(`${BASE}/../perfume-private/staging/a.jpg`, BASE)).toBeNull();
    expect(mediaObjectKeyOf(`${BASE}/images//a.jpg`, BASE)).toBeNull();
    expect(mediaObjectKeyOf(`${BASE}/images/a.svg`, BASE)).toBeNull();
  });
});

describe("isMediaObjectKey", () => {
  it("accepts nested plain segments with an image extension only", () => {
    expect(isMediaObjectKey("images/a-b_c.JPG")).toBe(true);
    expect(isMediaObjectKey("perf/seed.webp")).toBe(true);
    expect(isMediaObjectKey("/images/a.jpg")).toBe(false);
    expect(isMediaObjectKey("images/a.jpg/..")).toBe(false);
    expect(isMediaObjectKey("images/a b.jpg")).toBe(false);
  });
});

describe("mediaImageUrl", () => {
  it("writes the options in one fixed order, so a variant always has one URL", () => {
    expect(mediaImageUrl("images/a.jpg", { quality: 75, format: "webp", fit: "cover", height: 300, width: 200 })).toBe("/_media/images/a.jpg?w=200&h=300&fit=cover&f=webp&q=75");
  });

  it("names a fit only when both sides are set", () => {
    expect(mediaImageUrl("images/a.jpg", { width: 200, fit: "cover", format: "webp", quality: 75 })).toBe("/_media/images/a.jpg?w=200&f=webp&q=75");
  });
});

describe("mediaImageSrc", () => {
  it("turns a public media URL into a WebP variant at the asked size, cover when both sides are set", () => {
    expect(mediaImageSrc(`${BASE}/images/a.jpg`, BASE, { width: 64, height: 80 })).toBe("/_media/images/a.jpg?w=64&h=80&fit=cover&f=webp&q=75");
  });

  it("keeps a named known format and quality, and falls back for unknown ones", () => {
    expect(mediaImageSrc(`${BASE}/images/a.jpg`, BASE, { width: 64, format: "jpeg", quality: 60 })).toBe("/_media/images/a.jpg?w=64&f=jpeg&q=60");
    expect(mediaImageSrc(`${BASE}/images/a.jpg`, BASE, { width: 64, format: "avif", quality: 500 })).toBe("/_media/images/a.jpg?w=64&f=webp&q=75");
  });

  it("returns any other source unchanged", () => {
    expect(mediaImageSrc("blob:https://shop.example/1", BASE, { width: 64 })).toBe("blob:https://shop.example/1");
    expect(mediaImageSrc("/api/v1/admin/media/1/file", BASE, { width: 64 })).toBe("/api/v1/admin/media/1/file");
  });
});
