import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import LandingPopular from "~/components/shop/LandingPopular.vue";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";
import type { PopularItems } from "~~/shared/schemas/popular";

const card = (slug: string, over: Partial<PerfumeCard> = {}): PerfumeCard => ({
  id: `id-${slug}`,
  slug,
  name: { fa: `عطر ${slug}`, en: `Scent ${slug}` },
  image: { url: `https://media.test/${slug}.webp`, alt: { fa: `تصویر ${slug}`, en: `Photo ${slug}` }, width: 600, height: 800 },
  fromPriceToman: 180_000,
  unavailable: false,
  ...over,
});
const items = (...slugs: string[]): PopularItems => ({ items: slugs.map((s) => card(s)) });

let requests: Record<string, unknown>[] = [];
let respond: (query: Record<string, unknown>) => Promise<unknown> | unknown = () => items();
registerEndpoint("/api/v1/catalog/popular", async (event) => {
  const query = getQuery(event) as Record<string, unknown>;
  requests.push(query);
  const out = await respond(query);
  if (out === "error") {
    event.node.res.statusCode = 500;
    return { code: "internal_error" };
  }
  return out;
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(initial: PopularItems | null, route = "/") {
  const wrapper = await mountSuspended(LandingPopular, { props: { initial }, route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type W = Awaited<ReturnType<typeof mount>>;
const tabs = (w: W) => w.findAll('[role="tab"]');
const cards = (w: W) => w.findAll('[data-slot="popular-card"]');

describe("landing Popular section", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    requests = [];
    respond = () => items();
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the heading and four tabs with Women selected, rendering the feed's items without a request", async () => {
    const wrapper = await mount(items("a", "b"));
    expect(wrapper.find("h2").text()).toBe("عطرهایی که مردم بیشتر سراغشان می‌روند");
    expect(tabs(wrapper).map((t) => t.text())).toEqual(["زنانه", "مردانه", "سرد", "گرم"]);
    expect(tabs(wrapper).map((t) => t.attributes("aria-selected"))).toEqual(["true", "false", "false", "false"]);
    expect(cards(wrapper)).toHaveLength(2);
    expect(requests).toHaveLength(0);
  });

  it("renders each card as a link to its perfume page with name, From price, unavailable label and a heart", async () => {
    const wrapper = await mount({ items: [card("a"), card("b", { unavailable: true })] }, "/en");
    const [a, b] = cards(wrapper);
    expect(a!.find("a").attributes("href")).toBe("/en/perfume/a");
    expect(a!.text()).toContain("Scent a");
    expect(a!.text()).toContain("From 180,000 Toman");
    expect(b!.text()).toContain("Unavailable");
    expect(b!.text()).not.toContain("Toman");
    expect(b!.find("img").classes().join(" ")).toMatch(/opacity-/); // the picture is dimmed, the text keeps its contrast
    expect(a!.find('[data-slot="favorite"]').exists()).toBe(true);
  });

  it("makes rank 1 the large card, including a lone result", async () => {
    const many = await mount(items("a", "b", "c", "d", "e", "f", "g"));
    const all = cards(many);
    expect(all).toHaveLength(7);
    expect(all[0]!.attributes("data-large")).toBe("true");
    for (const c of all.slice(1)) expect(c.attributes("data-large")).toBeUndefined();
    mounted.splice(0).forEach((w) => w.unmount());
    const lone = await mount(items("only"));
    expect(cards(lone)[0]!.attributes("data-large")).toBe("true");
  });

  it("loads another tab with its filter on selection and caches it", async () => {
    respond = (q) => (q.gender === "men" ? items("m1", "m2", "m3") : items());
    const wrapper = await mount(items("a"));
    await tabs(wrapper)[1]!.trigger("mousedown");
    await tabs(wrapper)[1]!.trigger("click");
    await settle();
    expect(requests).toEqual([{ gender: "men" }]);
    expect(cards(wrapper).map((c) => c.find("a").attributes("href"))).toEqual(["/perfume/m1", "/perfume/m2", "/perfume/m3"]);
    await tabs(wrapper)[0]!.trigger("mousedown");
    await tabs(wrapper)[0]!.trigger("click");
    await settle();
    expect(cards(wrapper)).toHaveLength(1);
    await tabs(wrapper)[1]!.trigger("mousedown");
    await tabs(wrapper)[1]!.trigger("click");
    await settle();
    expect(requests).toHaveLength(1); // men came from the cache
  });

  it("prefetches a tab on pointer enter and focus, before it is chosen", async () => {
    const wrapper = await mount(items("a"));
    await tabs(wrapper)[2]!.trigger("pointerenter");
    await settle();
    expect(requests).toEqual([{ temperature: "cold" }]);
    await tabs(wrapper)[3]!.trigger("focus");
    await settle();
    expect(requests).toEqual([{ temperature: "cold" }, { temperature: "warm" }]);
  });

  it("links 'View all popular' to the Popular sort plus the active tab's filter", async () => {
    const wrapper = await mount(items("a"));
    expect(wrapper.find('a[data-slot="popular-view-all"]').attributes("href")).toBe("/shop?sort=popular&gender=women");
    await tabs(wrapper)[2]!.trigger("mousedown");
    await tabs(wrapper)[2]!.trigger("click");
    await settle();
    expect(wrapper.find('a[data-slot="popular-view-all"]').attributes("href")).toBe("/shop?sort=popular&temperature=cold");
  });

  it("builds the View all link under /en", async () => {
    const wrapper = await mount(items("a"), "/en");
    expect(wrapper.find('a[data-slot="popular-view-all"]').attributes("href")).toBe("/en/shop?sort=popular&gender=women");
  });

  it("shows a message for an empty tab and keeps every tab selectable", async () => {
    respond = () => items();
    const wrapper = await mount(items("a"));
    await tabs(wrapper)[3]!.trigger("mousedown");
    await tabs(wrapper)[3]!.trigger("click");
    await settle();
    expect(wrapper.find('[data-slot="popular-empty"]').text()).not.toBe("");
    expect(cards(wrapper)).toHaveLength(0);
    for (const tab of tabs(wrapper)) expect(tab.attributes("disabled")).toBeUndefined();
    expect(wrapper.find('a[data-slot="popular-view-all"]').exists()).toBe(true);
  });

  it("shows same-count placeholders while a tab loads", async () => {
    let release!: (v: unknown) => void;
    respond = () => new Promise((resolve) => (release = resolve));
    const wrapper = await mount(items("a"));
    await tabs(wrapper)[1]!.trigger("mousedown");
    await tabs(wrapper)[1]!.trigger("click");
    await flushPromises();
    expect(wrapper.findAll('[data-slot="popular-skeleton"]')).toHaveLength(7);
    release(items("m"));
    await settle();
    expect(wrapper.findAll('[data-slot="popular-skeleton"]')).toHaveLength(0);
  });

  it("shows an error with Retry when a tab fails and recovers on retry", async () => {
    respond = () => "error";
    const wrapper = await mount(items("a"));
    await tabs(wrapper)[1]!.trigger("mousedown");
    await tabs(wrapper)[1]!.trigger("click");
    await settle();
    expect(wrapper.find('[data-slot="popular-error"]').exists()).toBe(true);
    respond = () => items("m1");
    await wrapper.find('[data-slot="popular-retry"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-slot="popular-error"]').exists()).toBe(false);
    expect(cards(wrapper)).toHaveLength(1);
  });

  it("fetches the Women tab itself when the feed section failed", async () => {
    respond = () => items("w1", "w2");
    const wrapper = await mount(null);
    expect(requests).toEqual([{ gender: "women" }]);
    expect(cards(wrapper)).toHaveLength(2);
  });

  it("moves between tabs with arrow keys mirrored by direction: ArrowLeft is next in RTL, ArrowRight is next in LTR", async () => {
    const fa = await mount(items("a"));
    (tabs(fa)[0]!.element as HTMLElement).focus();
    await tabs(fa)[0]!.trigger("keydown", { key: "ArrowLeft" });
    await settle();
    expect(tabs(fa).map((t) => t.attributes("aria-selected"))).toEqual(["false", "true", "false", "false"]);
    mounted.splice(0).forEach((w) => w.unmount());
    const en = await mount(items("a"), "/en");
    (tabs(en)[0]!.element as HTMLElement).focus();
    await tabs(en)[0]!.trigger("keydown", { key: "ArrowRight" });
    await settle();
    expect(tabs(en).map((t) => t.attributes("aria-selected"))).toEqual(["false", "true", "false", "false"]);
  });

  it("gives tabs and panels fixed ids that reference each other (generated ids differ between server and client)", async () => {
    const wrapper = await mount(items("a"));
    const women = wrapper.find('[role="tab"][aria-selected="true"]');
    expect(women.attributes("id")).toBe("landing-popular-tab-women");
    expect(women.attributes("aria-controls")).toBe("landing-popular-panel-women");
    const panel = wrapper.find('[role="tabpanel"]');
    expect(panel.attributes("id")).toBe("landing-popular-panel-women");
    expect(panel.attributes("aria-labelledby")).toBe("landing-popular-tab-women");
    await tabs(wrapper)[1]!.trigger("mousedown");
    await tabs(wrapper)[1]!.trigger("click");
    await settle();
    const men = wrapper.find('[role="tabpanel"]');
    expect(men.attributes("id")).toBe("landing-popular-panel-men");
    expect(men.attributes("aria-labelledby")).toBe("landing-popular-tab-men");
    expect(wrapper.find("#landing-popular-tab-men").exists()).toBe(true);
  });

  it("uses a roving tabindex and supports Home and End", async () => {
    const wrapper = await mount(items("a"));
    expect(tabs(wrapper).map((t) => t.attributes("tabindex"))).toEqual(["0", "-1", "-1", "-1"]);
    (tabs(wrapper)[0]!.element as HTMLElement).focus();
    await tabs(wrapper)[0]!.trigger("keydown", { key: "End" });
    await settle();
    expect(tabs(wrapper).map((t) => t.attributes("aria-selected"))).toEqual(["false", "false", "false", "true"]);
    expect(tabs(wrapper).map((t) => t.attributes("tabindex"))).toEqual(["-1", "-1", "-1", "0"]);
    await tabs(wrapper)[3]!.trigger("keydown", { key: "Home" });
    await settle();
    expect(tabs(wrapper).map((t) => t.attributes("aria-selected"))).toEqual(["true", "false", "false", "false"]);
  });

  it("labels the tab list", async () => {
    const wrapper = await mount(items("a"), "/en");
    expect(wrapper.find('[role="tablist"]').attributes("aria-label")).toBe("Popular perfumes by category");
  });

  it("uses the tablist/tabpanel pattern", async () => {
    const wrapper = await mount(items("a"));
    expect(wrapper.find('[role="tablist"]').exists()).toBe(true);
    expect(wrapper.find('[role="tabpanel"]').exists()).toBe(true);
  });
});
