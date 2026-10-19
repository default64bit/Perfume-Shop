import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import LandingSearch from "~/components/shop/LandingSearch.vue";
import type { SearchSuggestions } from "~~/shared/schemas/search-suggestions";

// The target pages do not exist in the test app, so record where navigation was asked to go
// (`navigateTo` pushes on the router).
const navigations: string[] = [];
// Installed after mounting, so the route that selects the locale is not swallowed.
const trackNavigation = () =>
  vi.spyOn(useRouter(), "push").mockImplementation(async (to) => {
    navigations.push(typeof to === "string" ? to : String((to as { path?: string }).path));
  });

const perfume = (n: number, over: Record<string, unknown> = {}) => ({
  id: `id-${n}`,
  slug: `scent-${n}`,
  name: { fa: `عطر ${n}`, en: `Scent ${n}` },
  brand: { fa: "میزون", en: "Maison" },
  image: { url: `https://media.test/${n}.webp`, alt: { fa: `تصویر ${n}`, en: `Photo ${n}` }, width: 200, height: 200 },
  fromPriceToman: 250_000,
  unavailable: false,
  ...over,
});
const results: SearchSuggestions = {
  perfumes: [perfume(1), perfume(2, { unavailable: true })],
  brands: [{ id: "b-1", name: { fa: "میزون", en: "Maison" } }],
  notes: [{ id: "n-1", name: { fa: "رز", en: "Rose" } }],
};

let requests: string[] = [];
let respond: (q: string) => Promise<unknown> | unknown = () => results;
registerEndpoint("/api/v1/catalog/search-suggestions", async (event) => {
  const q = String(getQuery(event).q);
  requests.push(q);
  const out = await respond(q);
  if (out === "error") {
    event.node.res.statusCode = 500;
    return { code: "internal_error" };
  }
  return out;
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = async () => {
  await flushPromises();
  await wait(60);
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(route = "/") {
  const wrapper = await mountSuspended(LandingSearch, { route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type W = Awaited<ReturnType<typeof mount>>;
const input = (w: W) => w.find('input[role="combobox"]');
async function type(w: W, text: string, debounce = true) {
  await input(w).setValue(text);
  if (debounce) await wait(320);
  await settle();
}
const options = (w: W) => w.findAll('[role="option"]');
const key = (w: W, k: string) => input(w).trigger("keydown", { key: k });

describe("landing search combobox", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    requests = [];
    navigations.length = 0;
    respond = () => results;
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("is a search form that works without scripts: GET to the catalog with name=q, per locale", async () => {
    const fa = await mount();
    const form = fa.find('form[role="search"]');
    expect(form.attributes("action")).toBe("/shop");
    expect(form.attributes("method")).toBe("get");
    expect(input(fa).attributes("name")).toBe("q");
    mounted.splice(0).forEach((w) => w.unmount());
    const en = await mount("/en");
    expect(en.find("form").attributes("action")).toBe("/en/shop");
  });

  it("exposes the combobox pattern, collapsed with no panel until two characters are typed", async () => {
    const wrapper = await mount();
    expect(input(wrapper).attributes("aria-expanded")).toBe("false");
    expect(input(wrapper).attributes("aria-autocomplete")).toBe("list");
    await type(wrapper, "r");
    expect(requests).toEqual([]);
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    await type(wrapper, "  ");
    expect(requests).toEqual([]);
  });

  it("debounces: rapid typing makes one request for the final text", async () => {
    const wrapper = await mount();
    await type(wrapper, "ro", false);
    await wait(80);
    await type(wrapper, "ros", false);
    await wait(80);
    await type(wrapper, "rose");
    expect(requests).toEqual(["rose"]);
  });

  it("lists perfumes, then brand and note entries, then always a last See all option", async () => {
    const wrapper = await mount("/en");
    await type(wrapper, "rose");
    expect(input(wrapper).attributes("aria-expanded")).toBe("true");
    const rows = options(wrapper);
    expect(rows).toHaveLength(5);
    expect(rows[0]!.text()).toContain("Scent 1");
    expect(rows[0]!.text()).toContain("Maison");
    expect(rows[0]!.text()).toContain("From 250,000 Toman");
    expect(rows[1]!.text()).toContain("Unavailable");
    expect(rows[1]!.text()).not.toContain("Toman");
    expect(rows[0]!.find("a").attributes("href")).toBe("/en/perfume/scent-1");
    expect(rows[2]!.find("a").attributes("href")).toBe("/en/shop?brand=b-1");
    expect(rows[3]!.find("a").attributes("href")).toBe("/en/shop?note=n-1");
    expect(rows[4]!.find("a").attributes("href")).toBe("/en/shop?q=rose");
    expect(rows[4]!.text()).toContain("rose");
  });

  it("sends the raw text and shows Persian digits and Toman under fa", async () => {
    const wrapper = await mount();
    await type(wrapper, "گل رز");
    expect(requests).toEqual(["گل رز"]);
    expect(options(wrapper)[0]!.text()).toContain("از ۲۵۰٬۰۰۰ تومان");
  });

  it("moves through every option with the arrow keys, wrapping, and mirrors the active row in aria-activedescendant", async () => {
    const wrapper = await mount("/en");
    await type(wrapper, "rose");
    await key(wrapper, "ArrowDown");
    let rows = options(wrapper);
    expect(rows[0]!.attributes("aria-selected")).toBe("true");
    expect(input(wrapper).attributes("aria-activedescendant")).toBe(rows[0]!.attributes("id"));
    await key(wrapper, "ArrowUp");
    rows = options(wrapper);
    expect(rows[4]!.attributes("aria-selected")).toBe("true"); // wrapped to See all
    await key(wrapper, "ArrowDown");
    expect(options(wrapper)[0]!.attributes("aria-selected")).toBe("true");
  });

  it("opens the highlighted row on Enter, and the results page when nothing is highlighted", async () => {
    const wrapper = await mount("/en");
    trackNavigation();
    await type(wrapper, "rose");
    await key(wrapper, "ArrowDown");
    await key(wrapper, "Enter");
    expect(navigations).toEqual(["/en/perfume/scent-1"]);
    mounted.splice(0).forEach((w) => w.unmount());
    const again = await mount("/en");
    trackNavigation();
    await type(again, "oud");
    await key(again, "Enter");
    expect(navigations.at(-1)).toBe("/en/shop?q=oud");
  });

  it("closes on the first Escape and clears the text on the second", async () => {
    const wrapper = await mount();
    await type(wrapper, "rose");
    await key(wrapper, "Escape");
    expect(input(wrapper).attributes("aria-expanded")).toBe("false");
    expect((input(wrapper).element as HTMLInputElement).value).toBe("rose");
    await key(wrapper, "Escape");
    expect((input(wrapper).element as HTMLInputElement).value).toBe("");
  });

  it("announces the number of suggestions politely", async () => {
    const wrapper = await mount("/en");
    await type(wrapper, "rose");
    const live = wrapper.find('[aria-live="polite"]');
    expect(live.text()).toContain("4 suggestions available");
  });

  it("shows No matches with the See all option when nothing matches", async () => {
    respond = () => ({ perfumes: [], brands: [], notes: [] });
    const wrapper = await mount("/en");
    await type(wrapper, "zzzz");
    expect(wrapper.find('[data-slot="search-empty"]').text()).toContain("No matches for “zzzz”");
    expect(options(wrapper)).toHaveLength(1);
    expect(options(wrapper)[0]!.find("a").attributes("href")).toBe("/en/shop?q=zzzz");
  });

  it("shows an error with Retry while See all keeps working, and recovers on retry", async () => {
    respond = () => "error";
    const wrapper = await mount("/en");
    await type(wrapper, "rose");
    expect(wrapper.find('[data-slot="search-error"]').exists()).toBe(true);
    expect(options(wrapper).at(-1)!.find("a").attributes("href")).toBe("/en/shop?q=rose");
    respond = () => results;
    await wrapper.find('[data-slot="search-retry"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-slot="search-error"]').exists()).toBe(false);
    expect(options(wrapper)).toHaveLength(5);
  });

  it("shows a spinner row while loading and keeps the previous results visible for the next query", async () => {
    const wrapper = await mount("/en");
    await type(wrapper, "rose");
    expect(options(wrapper)).toHaveLength(5);
    let release!: (v: unknown) => void;
    respond = () => new Promise((resolve) => (release = resolve));
    await type(wrapper, "roses");
    expect(wrapper.find('[data-slot="search-loading"]').exists()).toBe(true);
    expect(options(wrapper).length).toBeGreaterThanOrEqual(5); // previous results stay
    release({ perfumes: [], brands: [], notes: [] });
    await settle();
    expect(wrapper.find('[data-slot="search-loading"]').exists()).toBe(false);
  });
});
