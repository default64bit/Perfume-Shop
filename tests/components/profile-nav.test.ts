import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import ProfileNav from "~/components/shop/ProfileNav.vue";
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
async function mountNav(locale: "fa" | "en", path: string, desktop = false) {
  setDesktop(desktop);
  await useNuxtApp().$i18n.setLocale(locale);
  const wrapper = await mountSuspended(ProfileNav, { route: locale === "en" ? `/en${path}` : path, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const ORDER = ["account", "addresses", "wallet", "orders", "favorites"];
const LABELS = {
  en: { account: "Account", addresses: "Addresses", wallet: "Wallet", orders: "Orders", favorites: "Favorites" },
  fa: { account: "حساب کاربری", addresses: "نشانی‌ها", wallet: "کیف پول", orders: "سفارش‌ها", favorites: "علاقه‌مندی‌ها" },
};
const HREFS = { account: "/profile", addresses: "/profile/addresses", wallet: "/profile/wallet", orders: "/profile/orders", favorites: "/profile/favorites" };

describe.each(["en", "fa"] as const)("ProfileNav sidebar at lg and up (%s)", (locale) => {
  const prefix = locale === "en" ? "/en" : "";

  it("is one labelled nav card with the five sections in order, as links with an 18 px icon", async () => {
    const wrapper = await mountNav(locale, "/profile/wallet", true);
    expect(wrapper.findAll("nav")).toHaveLength(1);
    const nav = wrapper.find("nav");
    expect(nav.attributes("data-variant")).toBe("sidebar");
    expect(nav.attributes("aria-label")).toBe(locale === "en" ? "Profile sections" : "بخش‌های پروفایل");
    expect(nav.classes()).toEqual(expect.arrayContaining(["bg-shop-surface", "border-shop-line", "rounded-shop-panel"]));
    const links = nav.findAll("a");
    expect(links.map((link) => link.attributes("data-section"))).toEqual(ORDER);
    expect(links.map((link) => link.text())).toEqual(ORDER.map((key) => LABELS[locale][key as keyof typeof LABELS.en]));
    expect(links.map((link) => link.attributes("href"))).toEqual(ORDER.map((key) => `${prefix}${HREFS[key as keyof typeof HREFS]}`));
    for (const link of links) {
      const icon = link.find("svg");
      expect(icon.exists()).toBe(true);
      expect(icon.attributes("aria-hidden")).toBe("true");
      expect(icon.attributes("width")).toBe("18");
      expect(icon.attributes("height")).toBe("18");
    }
  });

  it("marks only the active section with aria-current=page and the inverse pill", async () => {
    const wrapper = await mountNav(locale, "/profile/wallet", true);
    const links = wrapper.findAll("nav a");
    const current = links.filter((link) => link.attributes("aria-current") === "page");
    expect(current.map((link) => link.attributes("data-section"))).toEqual(["wallet"]);
    expect(current[0]!.classes()).toEqual(expect.arrayContaining(["bg-shop-inverse", "text-shop-inverse-ink", "rounded-shop-pill"]));
    for (const link of links.filter((link) => link.attributes("data-section") !== "wallet")) {
      expect(link.classes()).not.toContain("bg-shop-inverse");
      expect(link.attributes("aria-current")).toBeUndefined();
    }
  });

  it("marks Account at the parent route", async () => {
    const wrapper = await mountNav(locale, "/profile", true);
    expect(wrapper.find('a[aria-current="page"]').attributes("data-section")).toBe("account");
  });

  it("keeps every item a keyboard-focusable link and the Orders link in place", async () => {
    const wrapper = await mountNav(locale, "/profile", true);
    const links = wrapper.findAll("nav a");
    expect(links).toHaveLength(5);
    for (const link of links) {
      expect(link.attributes("href")).toBeTruthy();
      expect(link.attributes("tabindex")).toBeUndefined();
      expect(link.classes().join(" ")).toContain("focus-visible:ring-2");
    }
    expect(wrapper.find('a[data-section="orders"]').attributes("href")).toBe(`${prefix}/profile/orders`);
  });

  it("has no axe violations", async () => {
    const wrapper = await mountNav(locale, "/profile/addresses", true);
    expect(await axeViolations(wrapper.element.parentElement!)).toEqual([]);
  });
});

describe.each(["en", "fa"] as const)("ProfileNav pill carousel below lg (%s)", (locale) => {
  const prefix = locale === "en" ? "/en" : "";

  it("is a sticky shadcn carousel of pills under the logo bar, in the same order", async () => {
    const wrapper = await mountNav(locale, "/profile/favorites", false);
    expect(wrapper.findAll("nav")).toHaveLength(1);
    const nav = wrapper.find("nav");
    expect(nav.attributes("data-variant")).toBe("pills");
    expect(nav.attributes("aria-label")).toBe(locale === "en" ? "Profile sections" : "بخش‌های پروفایل");
    expect(nav.classes()).toEqual(expect.arrayContaining(["sticky", "top-15", "bg-shop-bg"]));
    expect(nav.find('[data-slot="carousel"]').exists()).toBe(true);
    expect(nav.find('[data-slot="carousel-content"]').exists()).toBe(true);
    const links = nav.findAll("a");
    expect(links.map((link) => link.attributes("data-section"))).toEqual(ORDER);
    expect(links.map((link) => link.text())).toEqual(ORDER.map((key) => LABELS[locale][key as keyof typeof LABELS.en]));
    expect(links.map((link) => link.attributes("href"))).toEqual(ORDER.map((key) => `${prefix}${HREFS[key as keyof typeof HREFS]}`));
  });

  it("marks the active pill with aria-current=page and the inverse fill, the rest plain", async () => {
    const wrapper = await mountNav(locale, "/profile/favorites", false);
    const links = wrapper.findAll("nav a");
    const current = links.filter((link) => link.attributes("aria-current") === "page");
    expect(current.map((link) => link.attributes("data-section"))).toEqual(["favorites"]);
    expect(current[0]!.classes()).toEqual(expect.arrayContaining(["bg-shop-inverse", "text-shop-inverse-ink"]));
    expect(links.filter((link) => link.classes().includes("bg-shop-inverse"))).toHaveLength(1);
  });

  it("keeps the pills focusable links with icons, and the five of them keep their natural width", async () => {
    const wrapper = await mountNav(locale, "/profile", false);
    for (const link of wrapper.findAll("nav a")) {
      expect(link.attributes("tabindex")).toBeUndefined();
      expect(link.find("svg").attributes("width")).toBe("18");
      expect(link.classes()).toContain("whitespace-nowrap");
    }
    for (const item of wrapper.findAll('[data-slot="carousel-item"]')) expect(item.classes()).toContain("basis-auto");
  });

  it("has no axe violations", async () => {
    const wrapper = await mountNav(locale, "/profile/wallet", false);
    expect(await axeViolations(wrapper.element.parentElement!)).toEqual([]);
  });
});
