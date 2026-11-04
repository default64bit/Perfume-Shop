import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import PerfumeDialogHost from "~/components/shop/PerfumeDialogHost.vue";
import LanguageSwitch from "~/components/LanguageSwitch.vue";
import { usePerfumeDialogStore } from "~/stores/perfume-dialog";
import { resolveTags } from "unhead/utils";
import { readDialogState } from "~~/shared/utils/perfume-dialog";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";

// The modal-route mechanism of the product dialog against the real router: the opener pushes or
// replaces a history entry, the store follows `afterEach`, Back and Forward move the dialog.
const detail = (slug: string, over: Partial<PerfumeDetail> = {}): PerfumeDetail => ({
  id: `id-${slug}`,
  slug,
  name: { fa: `عطر ${slug}`, en: `Perfume ${slug}` },
  description: { fa: "توضیح", en: "About" },
  brand: { fa: "برند", en: "Brand" },
  gender: "both",
  temperature: "warm",
  notes: [],
  occasions: [],
  detailRows: [],
  images: [{ url: "https://media.test/a.webp", alt: { fa: "عکس", en: "Photo" }, width: 600, height: 800 }],
  sizes: [{ ml: 10, priceToman: 180_000, listPriceToman: 180_000 }],
  promotion: null,
  unavailable: false,
  rating: { average: null, count: 0 },
  ...over,
});
const SLUGS = ["oud-royal", "rose-water", "old-name"];
for (const slug of SLUGS) {
  // `old-name` was renamed: the API answers it with the canonical slug.
  registerEndpoint(`/api/v1/catalog/perfumes/${slug}`, () => detail(slug === "old-name" ? "new-name" : slug));
}
registerEndpoint("/api/v1/catalog/perfumes/new-name", () => detail("new-name"));

const desktop = (matches: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }));
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
const router = () => useRouter();
const path = () => router().currentRoute.value.fullPath;
const store = () => usePerfumeDialogStore();
const histState = () => window.history.state as Record<string, unknown>;
/** The opener, used from inside a component setup like a real card does. */
let dialog!: ReturnType<typeof usePerfumeDialog>;
const harness = defineComponent({ setup() { dialog = usePerfumeDialog(); return () => null; } });
const mounted: { unmount: () => void }[] = [];
async function start(route = "/shop?gender=women") {
  desktop(true);
  mounted.push(await mountSuspended(harness, { route }));
  await settle();
}

describe("the product dialog's modal route", () => {
  // The first navigation to a perfume address loads that page's lazy chunk, which can outlast `settle` on a
  // cold or slow machine. Load the chunks once up front so the waits below only measure the dialog's own work.
  beforeAll(async () => {
    for (const route of ["/perfume/oud-royal", "/en/perfume/oud-royal"])
      await Promise.all(
        router()
          .resolve(route)
          .matched.flatMap((record) => Object.values(record.components ?? {}))
          .map((component) => (typeof component === "function" ? (component as () => Promise<unknown>)() : component)),
      );
  });
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    await useNuxtApp().$i18n.setLocale("fa");
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    vi.unstubAllGlobals();
    await settle();
  });

  it("mints one token per page load and starts closed", async () => {
    await start();
    expect(store().token).toMatch(/^[0-9a-f-]{36}$/);
    expect(store().isOpen).toBe(false);
  });

  it("opens by pushing the perfume's address with the token, the background and depth 1", async () => {
    await start("/shop?gender=women");
    expect(dialog.open("oud-royal", { opener: "oud-royal" })).toBe(true);
    await settle();
    expect(path()).toBe("/perfume/oud-royal");
    expect(histState()).toMatchObject({ tok: store().token, bg: "/shop?gender=women", depth: 1, opener: "oud-royal" });
    expect(store().isOpen).toBe(true);
    expect(store().backgroundPath).toBe("/shop?gender=women");
    expect(store().depth).toBe(1);
  });

  it("uses the English address under /en and keeps the English background", async () => {
    await useNuxtApp().$i18n.setLocale("en");
    await start("/en/shop?sort=oldest");
    dialog.open("oud-royal");
    await settle();
    expect(path()).toBe("/en/perfume/oud-royal");
    expect(store().backgroundPath).toBe("/en/shop?sort=oldest");
  });

  it("opens a perfume from inside the dialog by replacing the entry, keeping background and depth", async () => {
    await start("/shop");
    dialog.open("oud-royal", { opener: "oud-royal" });
    await settle();
    const before = window.history.length;
    dialog.open("rose-water");
    await settle();
    expect(path()).toBe("/perfume/rose-water");
    expect(window.history.length).toBe(before);
    expect(store().backgroundPath).toBe("/shop");
    expect(store().depth).toBe(1);
    expect(store().opener).toBe("oud-royal");
  });

  it("closes by going back to the shop, so history ends where it began", async () => {
    await start("/shop?brand=x");
    dialog.open("oud-royal");
    await settle();
    dialog.close();
    await settle();
    await vi.waitFor(() => expect(path()).toBe("/shop?brand=x"));
    expect(store().isOpen).toBe(false);
  });

  it("Back closes it and Forward reopens it", async () => {
    await start("/shop");
    dialog.open("oud-royal");
    await settle();
    router().back();
    await vi.waitFor(() => expect(store().isOpen).toBe(false));
    expect(path()).toBe("/shop");
    router().forward();
    await vi.waitFor(() => expect(store().isOpen).toBe(true));
    expect(path()).toBe("/perfume/oud-royal");
    expect(store().backgroundPath).toBe("/shop");
  });

  it("is no dialog for an entry minted by another page load, a pasted link or a bad background", async () => {
    await start("/shop");
    await router().push({ path: "/perfume/oud-royal", state: { tok: "00000000-0000-4000-8000-000000000000", bg: "/shop", depth: 1, opener: null } });
    await settle();
    expect(store().isOpen).toBe(false);
    await router().push({ path: "/perfume/rose-water", state: { tok: store().token, bg: "https://evil.example/shop", depth: 1 } });
    await settle();
    expect(store().isOpen).toBe(false);
    await router().push({ path: "/perfume/old-name", state: { tok: store().token, bg: "/does-not-exist/at/all", depth: 1 } });
    await settle();
    expect(store().isOpen).toBe(false);
    await router().push("/perfume/oud-royal");
    await settle();
    expect(store().isOpen).toBe(false);
  });

  it("is never a dialog away from a perfume address, even with this page load's token", async () => {
    await start("/shop");
    await router().push({ path: "/about", state: { tok: store().token, bg: "/shop", depth: 1 } });
    await settle();
    expect(store().isOpen).toBe(false);
  });

  it("does not open below lg: the caller lets the link navigate", async () => {
    await start("/shop");
    desktop(false);
    expect(dialog.open("oud-royal")).toBe(false);
    await settle();
    expect(path()).toBe("/shop");
    expect(store().isOpen).toBe(false);
  });

  it("corrects a renamed slug in place, with no new entry and the dialog still open", async () => {
    await start("/shop");
    dialog.open("old-name", { opener: "old-name" });
    await settle();
    const before = window.history.length;
    dialog.replaceSlug("new-name");
    await settle();
    expect(path()).toBe("/perfume/new-name");
    expect(window.history.length).toBe(before);
    expect(store().isOpen).toBe(true);
    expect(histState()).toMatchObject({ bg: "/shop", depth: 1, opener: "old-name" });
    expect(readDialogState(histState(), store().token)).not.toBeNull();
  });

  describe("language switch", () => {
    it("replaces the entry with the other locale's address and a localized background", async () => {
      await start("/shop?gender=men");
      dialog.open("oud-royal", { opener: "oud-royal" });
      await settle();
      const before = window.history.length;
      expect(dialog.switchLocale("en")).toBe(true);
      await settle();
      expect(path()).toBe("/en/perfume/oud-royal");
      expect(window.history.length).toBe(before);
      expect(store().isOpen).toBe(true);
      expect(store().backgroundPath).toBe("/en/shop?gender=men");
      expect(dialog.switchLocale("fa")).toBe(true);
      await settle();
      expect(path()).toBe("/perfume/oud-royal");
      expect(store().backgroundPath).toBe("/shop?gender=men");
    });

    it("is left to normal navigation when no dialog is open", async () => {
      await start("/shop");
      expect(dialog.switchLocale("en")).toBe(false);
    });

    it("is used by the language menu's links while the dialog is open", async () => {
      await start("/shop?gender=men");
      dialog.open("oud-royal");
      await settle();
      const wrapper = await mountSuspended(LanguageSwitch, { route: path(), attachTo: document.body });
      mounted.push(wrapper);
      await wrapper.get("[data-slot='language-switch-trigger']").trigger("click");
      await settle();
      const english = document.body.querySelector<HTMLAnchorElement>("a[hreflang='en'][lang='en']");
      expect(english).not.toBeNull();
      english!.click();
      await settle();
      expect(path()).toBe("/en/perfume/oud-royal");
      expect(store().isOpen).toBe(true);
    });
  });

  it("ends Nuxt's loading phase for another in-dialog navigation, which never re-renders the page", async () => {
    await start("/shop");
    dialog.open("oud-royal");
    await settle();
    const ended = vi.fn();
    const off = useNuxtApp().hooks.hook("page:loading:end", ended);
    dialog.open("rose-water");
    await settle();
    expect(ended).toHaveBeenCalledTimes(1);
    off();
  });

  describe("the host", () => {
    async function mountHost() {
      const wrapper = await mountSuspended(PerfumeDialogHost, { route: path(), attachTo: document.body });
      mounted.push(wrapper);
      await settle();
      return wrapper;
    }
    const content = () => document.body.querySelector("[data-slot='perfume-dialog']");

    it("renders nothing while closed", async () => {
      await start("/shop");
      await mountHost();
      expect(content()).toBeNull();
    });

    it("shows the perfume with its name as an h2 dialog title while open, then closes it with the route", async () => {
      await start("/shop");
      await mountHost();
      dialog.open("oud-royal", { opener: "oud-royal" });
      await settle();
      await vi.waitFor(() => expect(content()).not.toBeNull());
      const heading = content()!.querySelector("h2[data-slot='perfume-name']");
      expect(heading?.textContent).toBe("عطر oud-royal");
      expect(document.body.querySelector("[role='dialog']")?.getAttribute("aria-labelledby")).toBe(heading?.id);
      router().back();
      await vi.waitFor(() => expect(store().isOpen).toBe(false));
    });

    it("closes through the router when the close control is used", async () => {
      await start("/shop?x=1");
      await mountHost();
      dialog.open("oud-royal");
      await settle();
      await vi.waitFor(() => expect(document.body.querySelector("[data-slot='perfume-dialog-close']")).not.toBeNull());
      document.body.querySelector<HTMLButtonElement>("[data-slot='perfume-dialog-close']")!.click();
      await vi.waitFor(() => expect(path()).toBe("/shop?x=1"));
      expect(store().isOpen).toBe(false);
    });

    it("moves to the canonical address when the opened slug was renamed", async () => {
      await start("/shop");
      await mountHost();
      dialog.open("old-name", { opener: "old-name" });
      await vi.waitFor(() => expect(path()).toBe("/perfume/new-name"));
      expect(store().isOpen).toBe(true);
    });

    it("sets the document title to the perfume's name while open and takes it back after closing, and adds no structured data", async () => {
      await start("/shop");
      await mountHost();
      const titles = async () => (await resolveTags(injectHead())).filter((tag) => tag.tag === "title").map((tag) => String(tag.textContent ?? ""));
      const before = await titles();
      const structured = async () => (await resolveTags(injectHead())).filter((tag) => tag.tag === "script" && tag.props.type === "application/ld+json");
      const structuredBefore = (await structured()).length;
      dialog.open("oud-royal");
      await settle();
      await vi.waitFor(async () => expect((await titles())[0]).toMatch(/^عطر oud-royal/));
      const tags = await resolveTags(injectHead());
      // (The canonical is the SEO module's, derived from the route; the e2e checks it stays the shop's in a browser.)
      expect((await structured()).length).toBe(structuredBefore);
      expect(JSON.stringify(tags.filter((tag) => tag.tag === "script"))).not.toContain('"Product"');
      router().back();
      await vi.waitFor(() => expect(store().isOpen).toBe(false));
      await settle();
      expect(await titles()).toEqual(before);
    });
  });
});
