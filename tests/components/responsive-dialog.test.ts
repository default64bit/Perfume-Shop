import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import ResponsiveDialog from "~/components/design-system/ResponsiveDialog.vue";
import { axeViolations } from "./support/axe";

function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches && query.includes("min-width: 1024px"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }));
}

const mounted: Array<{ unmount: () => void }> = [];
/** A host with an opener button and the dialog, so focus return can be observed. */
async function mountHost(options: { description?: string; footer?: boolean } = {}) {
  const open = ref(false);
  const host = defineComponent({
    setup() {
      return () =>
        h("div", [
          h("button", { id: "opener", type: "button", onClick: () => (open.value = true) }, "Open"),
          h(
            ResponsiveDialog,
            {
              open: open.value,
              "onUpdate:open": (value: boolean) => (open.value = value),
              title: "New address",
              description: options.description ?? "Description",
              closeLabel: "Close",
            },
            {
              default: () => h("div", [h("label", { for: "f" }, "City"), h("input", { id: "f", type: "text" })]),
              ...(options.footer ? { footer: () => h("button", { type: "button", id: "save" }, "Save address") } : {}),
            },
          ),
        ]);
    },
  });
  const wrapper = await mountSuspended(host, { attachTo: document.body });
  mounted.push(wrapper);
  return { wrapper, open, opener: () => document.getElementById("opener") as HTMLButtonElement };
}
const content = () => document.body.querySelector('[data-slot="responsive-dialog"]') as HTMLElement | null;
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushPromises();
};

beforeEach(() => setDesktop(true));
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.classList.remove("dark");
  document.documentElement.dir = "ltr";
  vi.unstubAllGlobals();
});

describe("ResponsiveDialog layout", () => {
  it("renders nothing until opened", async () => {
    await mountHost();
    expect(content()).toBeNull();
  });

  it("is a centered 480 px dialog at lg and up", async () => {
    const { open } = await mountHost({ description: "Add a delivery address." });
    open.value = true;
    await settle();
    const el = content()!;
    expect(el.getAttribute("role")).toBe("dialog");
    expect(el.getAttribute("data-mode")).toBe("dialog");
    expect(el.className).toContain("480px");
    expect(el.className).toContain("rounded-shop-panel");
    expect(el.className).toContain("shadow-shop-xl");
    expect(el.querySelector('[data-slot="responsive-dialog-handle"]')).toBeNull();
  });

  it("is a bottom drawer below lg, with a grab handle", async () => {
    setDesktop(false);
    const { open } = await mountHost({ description: "Add a delivery address." });
    open.value = true;
    await settle();
    const el = content()!;
    expect(el.getAttribute("role")).toBe("dialog");
    expect(el.getAttribute("data-mode")).toBe("drawer");
    expect(el.className).toContain("rounded-t-shop-panel");
    expect(el.className).toContain("bottom-0");
    expect(el.querySelector('[data-slot="responsive-dialog-handle"]')).not.toBeNull();
  });

  it("keeps its content, title and optional footer in both modes", async () => {
    for (const desktop of [true, false]) {
      setDesktop(desktop);
      const { open, wrapper } = await mountHost({ description: "Desc", footer: true });
      open.value = true;
      await settle();
      const el = content()!;
      expect(el.querySelector("h2, [data-slot='responsive-dialog-title']")?.textContent).toBe("New address");
      expect(el.querySelector("input#f")).not.toBeNull();
      expect(el.querySelector("#save")?.textContent).toBe("Save address");
      wrapper.unmount();
      mounted.pop();
      document.body.innerHTML = "";
    }
  });

  it("uses the shared storefront scrim and storefront tokens, not the admin defaults", async () => {
    const { open } = await mountHost({ description: "Desc" });
    open.value = true;
    await settle();
    const overlay = document.body.querySelector('[data-slot="responsive-dialog-overlay"]') as HTMLElement;
    expect(overlay.className).toContain("bg-shop-scrim");
    expect(overlay.className).toContain("backdrop-blur-(--shop-scrim-blur)");
    const classes = content()!.className.split(/\s+/);
    expect(classes).toContain("bg-shop-popover");
    expect(classes).toContain("border-shop-line");
    expect(classes).not.toContain("bg-popover");
  });
});

describe("ResponsiveDialog behavior", () => {
  it("names the dialog by its title and describes it by its description", async () => {
    const { open } = await mountHost({ description: "Add a delivery address." });
    open.value = true;
    await settle();
    const el = content()!;
    const titleId = el.getAttribute("aria-labelledby")!;
    expect(document.getElementById(titleId)?.textContent).toBe("New address");
    const descId = el.getAttribute("aria-describedby")!;
    expect(document.getElementById(descId)?.textContent).toBe("Add a delivery address.");
  });

  it("closes with Escape", async () => {
    const { open } = await mountHost({ description: "Desc" });
    open.value = true;
    await settle();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(open.value).toBe(false);
    expect(content()).toBeNull();
  });

  it("closes with the labelled close button", async () => {
    const { open } = await mountHost({ description: "Desc" });
    open.value = true;
    await settle();
    const close = content()!.querySelector('[data-slot="responsive-dialog-close"]') as HTMLButtonElement;
    expect(close.getAttribute("aria-label")).toBe("Close");
    close.click();
    await settle();
    expect(open.value).toBe(false);
  });

  it("moves focus into the dialog when it opens", async () => {
    const { open, opener } = await mountHost({ description: "Desc" });
    opener().focus();
    open.value = true;
    await settle();
    expect(content()!.contains(document.activeElement)).toBe(true);
  });

  it("returns focus to the element that opened it", async () => {
    const { open, opener } = await mountHost({ description: "Desc" });
    opener().focus();
    expect(document.activeElement).toBe(opener());
    open.value = true;
    await settle();
    open.value = false;
    await settle();
    expect(document.activeElement).toBe(opener());
  });

  it("returns focus to the opener after Escape in drawer mode too", async () => {
    setDesktop(false);
    const { open, opener } = await mountHost({ description: "Desc" });
    opener().focus();
    open.value = true;
    await settle();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(document.activeElement).toBe(opener());
  });
});

describe("ResponsiveDialog accessibility", () => {
  it.each([
    ["dialog", true],
    ["drawer", false],
  ] as const)("has no axe violations as a %s", async (_name, desktop) => {
    for (const { dir, dark } of [
      { dir: "ltr", dark: false },
      { dir: "rtl", dark: false },
      { dir: "ltr", dark: true },
      { dir: "rtl", dark: true },
    ] as const) {
      setDesktop(desktop);
      document.documentElement.dir = dir;
      document.documentElement.classList.toggle("dark", dark);
      const { open, wrapper } = await mountHost({ description: "Add a delivery address.", footer: true });
      open.value = true;
      await settle();
      expect(await axeViolations(content()!), `${desktop ? "dialog" : "drawer"} ${dir} ${dark ? "dark" : "light"}`).toEqual([]);
      wrapper.unmount();
      mounted.pop();
      document.body.innerHTML = "";
    }
  });
});
