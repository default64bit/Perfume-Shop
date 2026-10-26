import { afterEach, describe, expect, it } from "vitest";
import { h } from "vue";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { axeViolations } from "./support/axe";
import TextField from "~/components/design-system/TextField.vue";

const mounted: Array<{ unmount: () => void }> = [];
async function mountField(options: Parameters<typeof mountSuspended>[1] = {}) {
  const wrapper = await mountSuspended(TextField, { attachTo: document.body, ...options });
  mounted.push(wrapper);
  return wrapper;
}
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("TextField basics", () => {
  it("labels the input with a visible label and shows its value", async () => {
    const wrapper = await mountField({ props: { label: "Given name", modelValue: "Sara" } });
    const input = wrapper.find("input");
    const label = wrapper.find("label");
    expect(label.text()).toBe("Given name");
    expect(label.attributes("for")).toBe(input.attributes("id"));
    expect(input.attributes("id")).toBeTruthy();
    expect((input.element as HTMLInputElement).value).toBe("Sara");
  });

  it("emits update:modelValue as the shopper types", async () => {
    const wrapper = await mountField({ props: { label: "Given name", modelValue: "" } });
    await wrapper.find("input").setValue("Reza");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["Reza"]);
  });

  it("passes native attributes to the input, not the wrapper", async () => {
    const wrapper = await mountField({
      props: { label: "Given name" },
      attrs: { placeholder: "Given name", autocomplete: "given-name", maxlength: 50, name: "givenName" },
    });
    const input = wrapper.find("input");
    expect(input.attributes("placeholder")).toBe("Given name");
    expect(input.attributes("autocomplete")).toBe("given-name");
    expect(input.attributes("maxlength")).toBe("50");
    expect(input.attributes("name")).toBe("givenName");
    expect(wrapper.attributes("placeholder")).toBeUndefined();
  });

  it("uses a caller-supplied id for the label link", async () => {
    const wrapper = await mountField({ props: { label: "Postal code", id: "postal" } });
    expect(wrapper.find("input").attributes("id")).toBe("postal");
    expect(wrapper.find("label").attributes("for")).toBe("postal");
  });
});

describe("TextField error and helper wiring", () => {
  it("shows an error message and marks the input invalid and described by it", async () => {
    const wrapper = await mountField({ props: { label: "Postal code", error: "Enter 10 digits" } });
    const input = wrapper.find("input");
    const message = wrapper.find('[data-slot="text-field-error"]');
    expect(message.text()).toBe("Enter 10 digits");
    expect(input.attributes("aria-invalid")).toBe("true");
    expect(input.attributes("aria-describedby")).toBe(message.attributes("id"));
  });

  it("describes the input by its helper text when there is no error", async () => {
    const wrapper = await mountField({ props: { label: "Label", helper: "Optional, up to 30 characters" } });
    const input = wrapper.find("input");
    const helper = wrapper.find('[data-slot="text-field-helper"]');
    expect(helper.text()).toBe("Optional, up to 30 characters");
    expect(input.attributes("aria-describedby")).toBe(helper.attributes("id"));
    expect(input.attributes("aria-invalid")).toBeUndefined();
  });

  it("shows the error in place of the helper when both are given", async () => {
    const wrapper = await mountField({ props: { label: "Label", helper: "Helper", error: "Required" } });
    expect(wrapper.find('[data-slot="text-field-helper"]').exists()).toBe(false);
    expect(wrapper.find('[data-slot="text-field-error"]').text()).toBe("Required");
  });

  it("has no description or invalid state when neither is given", async () => {
    const wrapper = await mountField({ props: { label: "Label" } });
    const input = wrapper.find("input");
    expect(input.attributes("aria-describedby")).toBeUndefined();
    expect(input.attributes("aria-invalid")).toBeUndefined();
  });

  it("keeps a caller's own aria-describedby alongside its description", async () => {
    const wrapper = await mountField({ props: { label: "Label", helper: "Helper" }, attrs: { "aria-describedby": "outside" } });
    const ids = (wrapper.find("input").attributes("aria-describedby") ?? "").split(" ");
    expect(ids).toContain("outside");
    expect(ids).toContain(wrapper.find('[data-slot="text-field-helper"]').attributes("id"));
  });
});

describe("TextField states", () => {
  it("passes read-only and disabled to the input", async () => {
    const readonly = await mountField({ props: { label: "Phone", modelValue: "09120000000" }, attrs: { readonly: true } });
    expect(readonly.find("input").attributes("readonly")).toBeDefined();
    const disabled = await mountField({ props: { label: "Phone" }, attrs: { disabled: true } });
    expect(disabled.find("input").attributes("disabled")).toBeDefined();
  });

  it("numeric mode is always left-to-right with a numeric keyboard, even on an RTL page", async () => {
    document.documentElement.dir = "rtl";
    try {
      const wrapper = await mountField({ props: { label: "Postal code", numeric: true, modelValue: "1234567890" } });
      const input = wrapper.find("input");
      expect(input.attributes("dir")).toBe("ltr");
      expect(input.attributes("inputmode")).toBe("numeric");
    } finally {
      document.documentElement.dir = "ltr";
    }
  });

  it("lets a caller choose another input mode in numeric mode (for example tel)", async () => {
    const wrapper = await mountField({ props: { label: "Phone", numeric: true }, attrs: { inputmode: "tel" } });
    expect(wrapper.find("input").attributes("inputmode")).toBe("tel");
    expect(wrapper.find("input").attributes("dir")).toBe("ltr");
  });

  it("renders a trailing action inside the field and keeps it focusable and clickable", async () => {
    let clicks = 0;
    const wrapper = await mountField({
      props: { label: "Phone", modelValue: "09120000000" },
      attrs: { readonly: true },
      slots: { action: () => h("button", { type: "button", onClick: () => (clicks += 1) }, "Change") },
    });
    const action = wrapper.find('[data-slot="text-field-action"]');
    expect(action.exists()).toBe(true);
    expect(action.text()).toBe("Change");
    expect(wrapper.find('[data-slot="text-field-control"]').element.contains(action.element)).toBe(true);
    await action.find("button").trigger("click");
    expect(clicks).toBe(1);
    expect(wrapper.find("input").attributes("data-has-action")).toBeDefined();
  });
});

describe("TextField accessibility", () => {
  afterEach(() => {
    document.documentElement.dir = "ltr";
    document.documentElement.classList.remove("dark");
  });

  it.each([
    ["ltr", false],
    ["rtl", false],
    ["ltr", true],
    ["rtl", true],
  ] as const)("has no axe violations in every state (%s, dark=%s)", async (dir, dark) => {
    document.documentElement.dir = dir;
    document.documentElement.classList.toggle("dark", dark);
    const states: Array<Parameters<typeof mountSuspended>[1]> = [
      { props: { label: "Given name", modelValue: "Sara" }, attrs: { autocomplete: "given-name" } },
      { props: { label: "Postal code", numeric: true, helper: "10 digits" } },
      { props: { label: "Postal code", numeric: true, error: "Enter 10 digits", modelValue: "123" } },
      { props: { label: "Phone", modelValue: "09120000000" }, attrs: { readonly: true }, slots: { action: () => h("button", { type: "button" }, "Change") } },
      { props: { label: "Label" }, attrs: { disabled: true } },
    ];
    for (const options of states) {
      const wrapper = await mountField(options);
      expect(await axeViolations(wrapper.element)).toEqual([]);
    }
  });
});

