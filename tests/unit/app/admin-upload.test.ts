// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createUploader, precheckImage, UploadError } from "~/utils/admin-upload";

/** A controllable stand-in for XMLHttpRequest: the test decides when and how each request ends. */
class FakeXhr {
  static all: FakeXhr[] = [];
  upload = { onprogress: null as ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  responseText = "";
  method = "";
  url = "";
  body: unknown;
  headers: Record<string, string> = {};
  aborted = false;
  constructor() {
    FakeXhr.all.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  finish(status: number, body: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload?.();
  }
}
const file = (type = "image/png", size = 100) => new File([new Uint8Array(size)], "logo.png", { type });
const uploader = (concurrency = 3) => {
  FakeXhr.all = [];
  return createUploader({ concurrency, createXhr: () => new FakeXhr() as unknown as XMLHttpRequest });
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("precheckImage", () => {
  it("accepts JPEG, PNG and WebP up to 10 MiB and refuses the rest, for fast feedback only", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) expect(precheckImage(file(type))).toBeNull();
    expect(precheckImage(file("image/gif"))).toBe("unsupported_type");
    expect(precheckImage(file("image/png", 10 * 1024 * 1024 + 1))).toBe("too_large");
    expect(precheckImage(file("image/png", 10 * 1024 * 1024))).toBeNull();
  });
});

describe("uploader", () => {
  it("posts the raw file to the media route with its purpose and resolves the registered media", async () => {
    const { upload } = uploader();
    const done = upload(file(), "brand");
    await tick();
    const xhr = FakeXhr.all[0]!;
    expect([xhr.method, xhr.url]).toEqual(["POST", "/api/v1/admin/media?purpose=brand"]);
    expect(xhr.body).toBeInstanceOf(File);
    expect(xhr.headers["content-type"]).toBe("image/png");
    xhr.finish(201, { id: "m1", mimeType: "image/png", byteSize: 90, width: 10, height: 10, previewUrl: "/api/v1/admin/media/m1/file" });
    await expect(done).resolves.toMatchObject({ id: "m1", previewUrl: "/api/v1/admin/media/m1/file" });
  });

  it("reports upload progress as a fraction", async () => {
    const { upload } = uploader();
    const seen: number[] = [];
    const done = upload(file(), "brand", { onProgress: (fraction) => seen.push(fraction) });
    await tick();
    FakeXhr.all[0]!.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
    FakeXhr.all[0]!.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
    FakeXhr.all[0]!.finish(201, { id: "m1" });
    await done;
    expect(seen).toEqual([0.25, 1]);
  });

  it("rejects with the server's error code and status", async () => {
    const { upload } = uploader();
    const done = upload(file(), "brand");
    await tick();
    FakeXhr.all[0]!.finish(422, { statusCode: 422, data: { code: "not_decodable" } });
    await expect(done).rejects.toMatchObject({ code: "not_decodable", status: 422, network: false, aborted: false });
  });

  it("rejects as a network error when the request fails without an answer", async () => {
    const { upload } = uploader();
    const done = upload(file(), "brand");
    await tick();
    FakeXhr.all[0]!.onerror?.();
    const error = (await done.catch((e) => e)) as UploadError;
    expect(error).toBeInstanceOf(UploadError);
    expect([error.network, error.code]).toEqual([true, null]);
  });

  it("runs at most three uploads at once and starts the next as one finishes", async () => {
    const { upload } = uploader(3);
    const results = Array.from({ length: 5 }, () => upload(file(), "brand").catch((error) => error));
    await tick();
    expect(FakeXhr.all).toHaveLength(3);
    FakeXhr.all[0]!.finish(201, { id: "a" });
    await tick();
    expect(FakeXhr.all).toHaveLength(4);
    FakeXhr.all[1]!.finish(500, { data: { code: "internal-error" } });
    await tick();
    expect(FakeXhr.all).toHaveLength(5);
    for (const xhr of FakeXhr.all.slice(2)) xhr.finish(201, { id: "x" });
    await Promise.all(results);
  });

  it("aborts an in-flight upload through the signal and frees its slot", async () => {
    const { upload } = uploader(1);
    const controller = new AbortController();
    const first = upload(file(), "brand", { signal: controller.signal });
    const second = upload(file(), "brand");
    await tick();
    expect(FakeXhr.all).toHaveLength(1);
    controller.abort();
    await expect(first).rejects.toMatchObject({ aborted: true });
    expect(FakeXhr.all[0]!.aborted).toBe(true);
    await tick();
    expect(FakeXhr.all).toHaveLength(2);
    FakeXhr.all[1]!.finish(201, { id: "b" });
    await expect(second).resolves.toMatchObject({ id: "b" });
  });

  it("cancels a queued upload before it ever starts", async () => {
    const { upload } = uploader(1);
    const controller = new AbortController();
    const first = upload(file(), "brand");
    const queued = upload(file(), "brand", { signal: controller.signal });
    await tick();
    controller.abort();
    await expect(queued).rejects.toMatchObject({ aborted: true });
    FakeXhr.all[0]!.finish(201, { id: "a" });
    await first;
    expect(FakeXhr.all).toHaveLength(1);
  });
});
