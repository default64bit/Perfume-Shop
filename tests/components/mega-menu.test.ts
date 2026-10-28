import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import MegaMenu from "~/components/shop/MegaMenu.vue";
import { useHeaderOverlayStore } from "~/stores/header-overlay";

const image = { url: "https://media.test/a.webp", alt: { fa: "", en: "" }, width: 400, height: 300 };
const menu = {
  brands: [
    { id: "b1", name: { fa: "برند", en: "Brand One" }, image },
    { id: "b2", name: { fa: "برند ۲", en: "Brand Two" } },
  ],
  notes: [{ id: "n1", name: { fa: "عود", en: "Oud" } }],
  popular: [
    { slug: "royal-oud", name: { fa: "عود", en: "Royal Oud" }, image, fromPriceToman: 1250000, unavailable: true },
  ],
};
let payload: unknown = menu;
let status = 200;
let requests = 0;
registerEndpoint("/api/v1/catalog/menu", (event) => {
  requests += 1;
  event.node.res.statusCode = status;
  return status === 200 ? payload : { statusCode: status };
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(props: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(MegaMenu, { props: { label: "Shop", active: false, ...props }, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const trigger = (w: Awaited<ReturnType<typeof mount>>) => w.find('[data-slot="navigation-menu-trigger"]');
async function open(w: Awaited<ReturnType<typeof mount>>) {
  await trigger(w).trigger("click");
  await settle();
}
const rail = () => [...document.querySelectorAll<HTMLElement>('[data-slot="mega-rail"] button')];
const panelText = () => document.querySelector('[data-slot="mega-panel"]')?.textContent ?? "";

describe("shop mega menu", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    useHeaderOverlayStore().closeAll();
    payload = menu;
    status = 200;
    requests = 0;
  });
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
  });

  it("does not request menu data until it is opened, then opens on Brands", async () => {
    const w = await mount();
    expect(requests).toBe(0);
    await open(w);
    expect(requests).toBe(1);
    expect(rail().map((b) => b.getAttribute("aria-selected") ?? b.getAttribute("aria-current"))).toBeTruthy();
    expect(rail()[0]!.dataset.active).toBe("true");
    expect(panelText()).toContain("برند");
    expect(document.querySelector('a[href="/shop"]')).not.toBeNull();
  });

  it("switches panels by click and links cards through the route helpers", async () => {
    const w = await mount();
    await open(w);
    expect(document.querySelector('[data-slot="mega-panel"] a[href="/shop?brand=b1"]')).not.toBeNull();
    rail()[2]!.click();
    await settle();
    const card = document.querySelector<HTMLAnchorElement>('[data-slot="mega-panel"] a[href="/perfume/royal-oud"]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain("ناموجود");
    expect(card!.textContent).not.toContain("۱٬۲۵۰٬۰۰۰");
    rail()[1]!.click();
    await settle();
    expect(document.querySelector('a[href="/shop?note=n1"]')).not.toBeNull();
  });

  it("moves between rail items with the arrow keys", async () => {
    const w = await mount();
    await open(w);
    rail()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await settle();
    expect(rail()[1]!.dataset.active).toBe("true");
    expect(document.activeElement).toBe(rail()[1]);
  });

  it("keeps keys it handles inside the rail, so the navigation menu's own arrow handling cannot move focus too", async () => {
    const w = await mount();
    await open(w);
    const rail = () => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="mega-rail"] button'));
    const reached: string[] = [];
    const spy = (event: Event) => reached.push((event as KeyboardEvent).key);
    document.addEventListener("keydown", spy);
    try {
      rail()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      rail()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      // Both horizontal arrows too: the inline-start one is a no-op for the rail and must stay one.
      rail()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      rail()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      expect(reached).toEqual([]);
    } finally {
      document.removeEventListener("keydown", spy);
    }
  });

  it("shows a per-panel empty message when there is no data", async () => {
    payload = { brands: [], notes: [], popular: [] };
    const w = await mount();
    await open(w);
    expect(document.querySelector('[data-slot="mega-empty"]')).not.toBeNull();
    expect(document.querySelector('a[href="/shop"]')).not.toBeNull();
  });

  it("shows an error with Retry that re-runs the query, and keeps the Shop link", async () => {
    status = 500;
    const w = await mount();
    await open(w);
    expect(document.querySelector('[data-slot="mega-error"]')).not.toBeNull();
    expect(document.querySelector('a[href="/shop"]')).not.toBeNull();
    status = 200;
    const before = requests;
    document.querySelector<HTMLButtonElement>('[data-slot="mega-retry"]')!.click();
    await settle();
    expect(requests).toBeGreaterThan(before);
    expect(document.querySelector('[data-slot="mega-error"]')).toBeNull();
  });

  it("closes on Escape, and when another header overlay opens", async () => {
    const w = await mount();
    await open(w);
    expect(document.querySelector('[data-slot="mega-panel"]')).not.toBeNull();
    useHeaderOverlayStore().open("cart");
    await settle();
    expect(document.querySelector('[data-slot="mega-panel"]')).toBeNull();
    await open(w);
    expect(useHeaderOverlayStore().active).toBe("menu");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(document.querySelector('[data-slot="mega-panel"]')).toBeNull();
  });

  it("closes on route change", async () => {
    const w = await mount();
    await open(w);
    // eslint-disable-next-line link-checker/valid-route -- any real route; the locale root exists
    await navigateTo("/en");
    await settle();
    expect(document.querySelector('[data-slot="mega-panel"]')).toBeNull();
  });
});
