// @vitest-environment node
import { describe, expect, it } from "vitest";
import { multipartBoundary, parseMultipart } from "../../../server/utils/multipart";

const body = (boundary: string, parts: { name: string; filename?: string; data: Buffer | string }[]) =>
  Buffer.concat([
    ...parts.flatMap((part) => [
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${part.filename !== undefined ? `; filename="${part.filename}"` : ""}\r\n\r\n`),
      Buffer.from(part.data),
      Buffer.from("\r\n"),
    ]),
    Buffer.from(`--${boundary}--\r\n`),
  ]);

describe("multipart", () => {
  it("reads the boundary of a multipart/form-data type only", () => {
    expect(multipartBoundary("multipart/form-data; boundary=----abc123")).toBe("----abc123");
    expect(multipartBoundary('multipart/form-data; charset=utf-8; boundary="x y"')).toBe("x y");
    expect(multipartBoundary("application/json")).toBeNull();
    expect(multipartBoundary("multipart/form-data")).toBeNull();
    expect(multipartBoundary(undefined)).toBeNull();
  });

  it("splits fields and files, keeping binary data and filenames with separators intact", () => {
    const binary = Buffer.from([0, 255, 13, 10, 45, 45, 1]);
    const parts = parseMultipart(
      body("BB", [
        { name: "catalog", filename: "catalog.json", data: '{"a":1}' },
        { name: "files", filename: "brands/a; b.jpg", data: binary },
        { name: "fingerprint", data: "abc" },
      ]),
      "BB",
    )!;
    expect(parts.map((part) => [part.name, part.filename])).toEqual([["catalog", "catalog.json"], ["files", "brands/a; b.jpg"], ["fingerprint", undefined]]);
    expect(parts[0]!.data.toString()).toBe('{"a":1}');
    expect(parts[1]!.data.equals(binary)).toBe(true);
    expect(parts[2]!.data.toString()).toBe("abc");
  });

  it("returns null for a body that is not well formed, never a guess", () => {
    expect(parseMultipart(Buffer.from("nothing"), "BB")).toBeNull();
    expect(parseMultipart(Buffer.from("--BB\r\nContent-Disposition: form-data; name=\"a\"\r\n\r\nno end"), "BB")).toBeNull();
    expect(parseMultipart(Buffer.from("--BB\r\nX: y\r\n\r\nv\r\n--BB--"), "BB")).toBeNull();
  });
});
