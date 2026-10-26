import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { resolveTags } from "unhead/utils";
import ShopPage from "~/pages/shop/index.vue";

registerEndpoint("/api/v1/catalog/perfumes", () => ({ items: [], nextCursor: null, unknownIds: [] }));

const mounted: { unmount: () => void }[] = [];
async function headOf(route: string) {
  const wrapper = await mountSuspended(ShopPage, { route, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  const tags = await resolveTags(injectHead());
  return {
    robots: tags.filter((tag) => tag.tag === "meta" && tag.props.name === "robots").map((tag) => String(tag.props.content)),
    alternates: tags
      .filter((tag) => tag.tag === "link" && tag.props.rel === "alternate" && tag.props.hreflang)
      .map((tag) => ({ hreflang: String(tag.props.hreflang), href: String(tag.props.href) })),
  };
}
const path = (href: string) => new URL(href, "https://x.test").pathname;

describe("shop page head", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("declares the reciprocal Persian and English pair on both plain catalog pages, and does not mark them noindex", async () => {
    for (const route of ["/shop", "/en/shop"]) {
      const head = await headOf(route);
      expect(head.alternates.map((a) => [a.hreflang, path(a.href)]), route).toEqual([["fa-IR", "/shop"], ["en", "/en/shop"], ["x-default", "/shop"]]);
      expect(head.robots.filter((content) => content.includes("noindex")), route).toEqual([]);
    }
  });

  it("marks a URL that carries a query noindex,follow and declares no alternates, in both locales", async () => {
    for (const route of ["/shop?gender=women&sort=cheapest", "/en/shop?q=oud", "/shop?utm_source=x"]) {
      const head = await headOf(route);
      expect(head.robots, route).toContain("noindex, follow");
      expect(head.alternates, route).toEqual([]);
    }
  });
});
