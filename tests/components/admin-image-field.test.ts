import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import AdminImageField, { type ImageFieldValue } from "~/components/admin/AdminImageField.vue";
import { UploadError } from "~/utils/admin-upload";

const { uploadMock } = vi.hoisted(() => ({ uploadMock: vi.fn() }));
vi.mock("~/utils/admin-upload", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/admin-upload")>()), adminUploader: { upload: uploadMock } }));

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flushPromises();
};
const file = (type = "image/png", size = 2048, name = "logo.png") => new File([new Uint8Array(size)], name, { type });
const media = { id: "m1", mimeType: "image/png", byteSize: 2048, width: 90, height: 60, previewUrl: "/api/v1/admin/media/m1/file" };

const mounted: { unmount: () => void }[] = [];
let model: { value: ImageFieldValue | null };
let busy: boolean[];
async function mount(route = "/en", extra: Record<string, unknown> = {}, initial: ImageFieldValue | null = null) {
  const Host = defineComponent({
    setup() {
      const value = ref<ImageFieldValue | null>(initial);
      model = value;
      return () =>
        h(AdminImageField, { purpose: "brand", modelValue: value.value, "onUpdate:modelValue": (next: ImageFieldValue | null) => (value.value = next), onBusy: (b: boolean) => busy.push(b), ...extra });
    },
  });
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
async function pick(wrapper: Awaited<ReturnType<typeof mount>>, f: File) {
  const input = wrapper.find('input[type="file"]');
  Object.defineProperty(input.element, "files", { value: [f], configurable: true });
  await input.trigger("change");
  await settle();
}
const button = (wrapper: Awaited<ReturnType<typeof mount>>, text: string) => wrapper.findAll("button").find((b) => b.text().includes(text));

beforeEach(() => {
  uploadMock.mockReset();
  busy = [];
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("AdminImageField", () => {
  it("starts idle: no file selected, the format hint, and a Select file button", async () => {
    const wrapper = await mount();
    expect(wrapper.text()).toContain("No file selected");
    expect(wrapper.text()).toContain("JPEG, PNG or WebP, up to 10 MiB.");
    expect(button(wrapper, "Select file")).toBeDefined();
    expect(wrapper.find("img").exists()).toBe(false);
  });

  it("uploads on selection with progress and cancel, then shows the preview with name, type and size beside it", async () => {
    let finish!: (value: typeof media) => void;
    uploadMock.mockImplementation((_file: File, _purpose: string, hooks: { onProgress: (f: number) => void }) => {
      hooks.onProgress(0.4);
      return new Promise((resolve) => (finish = resolve));
    });
    const wrapper = await mount();
    await pick(wrapper, file());
    expect(uploadMock).toHaveBeenCalledWith(expect.any(File), "brand", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(wrapper.text()).toContain("Uploading…");
    expect(wrapper.find('[role="progressbar"]').attributes("aria-valuenow")).toBe("40");
    expect(button(wrapper, "Cancel upload")).toBeDefined();
    expect(busy).toEqual([true]);

    finish(media);
    await settle();
    expect(model.value).toMatchObject({ mediaObjectId: "m1", altFa: "", altEn: "", previewUrl: media.previewUrl, name: "logo.png", type: "image/png", size: 2048 });
    expect(wrapper.find("img").attributes("src")).toBe(media.previewUrl);
    expect(wrapper.text()).toContain("logo.png");
    expect(wrapper.text()).toContain("image/png · 2 KiB");
    expect(busy).toEqual([true, false]);
  });

  it("cancels an upload in flight and returns to idle without an error", async () => {
    uploadMock.mockImplementation((_f: File, _p: string, hooks: { signal: AbortSignal }) => new Promise((_resolve, reject) => hooks.signal.addEventListener("abort", () => reject(new UploadError(null, null, false, true)))));
    const wrapper = await mount();
    await pick(wrapper, file());
    await button(wrapper, "Cancel upload")!.trigger("click");
    await settle();
    expect(wrapper.text()).toContain("No file selected");
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(model.value).toBeNull();
  });

  it("explains a server refusal and retries the same file", async () => {
    uploadMock.mockRejectedValueOnce(new UploadError("not_decodable", 422)).mockResolvedValueOnce(media);
    const wrapper = await mount();
    const chosen = file();
    await pick(wrapper, chosen);
    expect(wrapper.find('[role="alert"]').text()).toContain("This file could not be read as an image.");
    await button(wrapper, "Retry")!.trigger("click");
    await settle();
    expect(uploadMock).toHaveBeenCalledTimes(2);
    expect(uploadMock.mock.calls[1]![0]).toMatchObject({ name: chosen.name, size: chosen.size, type: chosen.type });
    expect(model.value?.mediaObjectId).toBe("m1");
  });

  it.each([
    [new UploadError("too_large", 413), "The file is larger than 10 MiB."],
    [new UploadError("rate_limited", 429), "Too many uploads."],
    [new UploadError(null, null, true), "could not reach the server"],
    [new UploadError(null, 500), "The upload failed."],
  ])("maps %s to a readable message", async (failure, text) => {
    uploadMock.mockRejectedValueOnce(failure);
    const wrapper = await mount();
    await pick(wrapper, file());
    expect(wrapper.find('[role="alert"]').text()).toContain(text);
  });

  it("refuses an unsupported type or an oversized file before uploading anything", async () => {
    const wrapper = await mount();
    await pick(wrapper, file("image/gif"));
    expect(wrapper.find('[role="alert"]').text()).toContain("Choose a JPEG, PNG or WebP image.");
    await pick(wrapper, file("image/png", 10 * 1024 * 1024 + 1));
    expect(wrapper.find('[role="alert"]').text()).toContain("larger than 10 MiB");
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("emits the alt texts as they are typed and shows server-reported alt errors", async () => {
    const initial: ImageFieldValue = { mediaObjectId: "m1", altFa: "", altEn: "", previewUrl: media.previewUrl };
    const wrapper = await mount("/en", { errors: { altFa: "Enter the alt text." } }, initial);
    const fa = wrapper.find("#image-brand-alt-fa");
    const en = wrapper.find("#image-brand-alt-en");
    expect(fa.attributes("dir")).toBe("rtl");
    expect(en.attributes("dir")).toBe("ltr");
    expect(wrapper.find("#image-brand-alt-fa-error").text()).toBe("Enter the alt text.");
    expect(fa.attributes("aria-invalid")).toBe("true");
    await fa.setValue("لوگو");
    await en.setValue("Logo");
    expect(model.value).toMatchObject({ altFa: "لوگو", altEn: "Logo" });
  });

  it("removes the image with a button, and opens the file chooser to replace it", async () => {
    const initial: ImageFieldValue = { mediaObjectId: "m1", altFa: "a", altEn: "b", previewUrl: media.previewUrl, width: 90, height: 60 };
    const wrapper = await mount("/en", {}, initial);
    expect(wrapper.text()).toContain("90 × 60 px");
    const click = vi.spyOn(wrapper.find('input[type="file"]').element as HTMLInputElement, "click");
    await button(wrapper, "Replace file")!.trigger("click");
    expect(click).toHaveBeenCalled();
    await wrapper.find('button[aria-label="Remove image"]').trigger("click");
    expect(model.value).toBeNull();
  });

  it("is operable by keyboard: every control is a native button or input with a name", async () => {
    const initial: ImageFieldValue = { mediaObjectId: "m1", altFa: "", altEn: "", previewUrl: media.previewUrl, name: "logo.png", type: "image/png", size: 2048 };
    const wrapper = await mount("/en", {}, initial);
    for (const control of wrapper.findAll("button, input:not([type=file])")) {
      expect(control.attributes("tabindex")).not.toBe("-1");
      const name = control.text() || control.attributes("aria-label") || wrapper.find(`label[for="${control.attributes("id")}"]`).text();
      expect(name.length, control.html()).toBeGreaterThan(0);
    }
  });

  it("uses Persian text and digits in fa", async () => {
    uploadMock.mockResolvedValueOnce({ ...media, byteSize: 2 * 1048576 });
    const wrapper = await mount("/");
    expect(wrapper.text()).toContain("فایلی انتخاب نشده");
    await pick(wrapper, file());
    expect(wrapper.text()).toContain("image/png · ۲٫۰ مگابایت".replace("٫", wrapper.text().includes("٫") ? "٫" : "."));
  });
});
