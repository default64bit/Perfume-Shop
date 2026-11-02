// @vitest-environment node
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decodeImages } from "../../../server/services/admin-catalog-import.service";
import { applyImageDefects } from "../../../shared/utils/catalog-import/resolve-perfumes";
import type { ImportTaxonomyRecord } from "../../../shared/schemas/admin-catalog-import";

const canvas = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 9, g: 99, b: 199 } } });

describe("decodeImages", () => {
  it("passes good images and names every defect with its reason code", async () => {
    const png = await canvas(16, 16).png().toBuffer();
    const animated = await sharp([png, await canvas(16, 16).negate().png().toBuffer()], { join: { animated: true } }).webp({ delay: [100, 100], loop: 0 }).toBuffer();
    const wide = await canvas(8001, 4).png().toBuffer();
    const truncated = (await canvas(64, 64).jpeg().toBuffer()).subarray(0, 120);
    const files = new Map<string, Buffer>([
      ["ok.png", png],
      ["anim.webp", animated],
      ["gif.gif", Buffer.from("GIF89a....")],
      ["huge.jpg", Buffer.concat([await canvas(8, 8).jpeg().toBuffer(), Buffer.alloc(10 * 1024 * 1024)])],
      ["wide.png", wide],
      ["cut.jpg", truncated],
    ]);
    const defects = await decodeImages(files);
    expect(Object.fromEntries(defects)).toEqual({
      "anim.webp": "image_animated",
      "gif.gif": "image_unsupported_type",
      "huge.jpg": "image_too_large",
      "wide.png": "image_too_many_pixels",
      "cut.jpg": "image_not_decodable",
    });
  });
});

describe("applyImageDefects", () => {
  const record = (over: Partial<ImportTaxonomyRecord>): ImportTaxonomyRecord => ({ kind: "brand", path: "brands[0]", nameEn: "A", nameFa: null, outcome: "create", image: { file: "a.jpg", altEn: "a", altFa: "ا" }, reasons: [], warnings: [], ...over });
  it("leaves out a created record whose image file is missing or defective; reused ones are untouched", () => {
    const out = applyImageDefects([record({}), record({ path: "brands[1]", image: { file: "b.jpg", altEn: "a", altFa: "ا" } }), record({ path: "brands[2]", outcome: "reuse", image: null })], new Set(["b.jpg"]), new Map([["b.jpg", "image_animated" as const]]));
    expect(out.map((r) => [r.outcome, r.reasons[0]?.code, r.reasons[0]?.path])).toEqual([
      ["left_out", "image_file_missing", "brands[0].image.file"],
      ["left_out", "image_animated", "brands[1].image.file"],
      ["reuse", undefined, undefined],
    ]);
  });
});
