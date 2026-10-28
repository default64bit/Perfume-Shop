import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, getQuery } from "h3";
import App from "~/app.vue";
import type { FavoriteItem, FavoriteLookupResult } from "~~/shared/schemas/favorites";
import { axeViolations } from "./support/axe";

// The Favorites page (profile spec "Favorite perfumes"; Figma `Profile / Favorites` 120:4894), in LTR
// and RTL, light and dark.
let items: FavoriteItem[];
let itemsFail: "no" | "first" | "later";
let removeFails: Set<string>;
let removeDelayMs = 0;
const itemCalls: Array<string | undefined> = [];
const removed: string[] = [];

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint("/api/v1/me/favorites/items", (event) => {
  const cursor = (getQuery(event).cursor as string | undefined) ?? undefined;
  itemCalls.push(cursor);
  if (itemsFail === "first" || (itemsFail === "later" && cursor)) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
  const start = cursor ? Number(Buffer.from(cursor, "base64url").toString()) : 0;
  const page = items.slice(start, start + 20);
  return { items: page, nextCursor: start + 20 < items.length ? Buffer.from(String(start + 20)).toString("base64url") : null };
});
const idOf = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`;
for (let n = 1; n <= 60; n += 1) {
  registerEndpoint(`/api/v1/me/favorites/${idOf(n)}`, {
    method: "DELETE",
    handler: async () => {
      removed.push(idOf(n));
      if (removeDelayMs) await new Promise((resolve) => setTimeout(resolve, removeDelayMs));
      if (removeFails.has(idOf(n))) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
      // The server's list loses it too, so the refetch after the write agrees.
      items = items.filter((item) => item.perfumeId !== idOf(n));
      return { ok: true };
    },
  });
}

const item = (n: number, overrides: Partial<FavoriteItem> = {}): FavoriteItem => ({
  perfumeId: idOf(n),
  state: "listed",
  slug: `perfume-${n}`,
  name: { fa: `عطر ${n}`, en: `Perfume ${n}` },
  image: { url: `https://media.test/perfumes/${n}.webp`, alt: { fa: `بطری ${n}`, en: `Bottle ${n}` }, width: 600, height: 800 },
  fromPriceToman: 180_000 + n,
  listFromPriceToman: 180_000 + n,
  promotionPercentage: null,
  favoritedAt: new Date(Date.UTC(2026, 9, 23, 12, 0) - n * 60_000).toISOString(),
  ...overrides,
});

function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches && query.includes("min-width: 1024px"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openFavorites(locale: "fa" | "en" = "en") {
  setDesktop(true);
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(App, { route: locale === "en" ? "/en/profile/favorites" : "/profile/favorites", attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type Wrapper = Awaited<ReturnType<typeof openFavorites>>;
const rows = (wrapper: Wrapper) => wrapper.findAll('[data-slot="favorite-row"]');
const i18n = () => useNuxtApp().$i18n;
const digitsOf = (text: string, locale: "fa" | "en") => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!).replaceAll(",", "٬") : text);

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  items = [item(1), item(2), item(3)];
  itemsFail = "no";
  removeFails = new Set();
  removeDelayMs = 0;
  itemCalls.length = 0;
  removed.length = 0;
});
afterEach(async () => {
  await settle();
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
  document.documentElement.classList.remove("dark");
  vi.unstubAllGlobals();
});

describe.each(["en", "fa"] as const)("Favorites page rows (%s)", (locale) => {
  it("shows the heading, the helper, and one row per favorite with a 64 x 72 photo, the localized name and the From price", async () => {
    const wrapper = await openFavorites(locale);
    expect(wrapper.find("h1").text()).toBe(i18n().t("profile.sections.favorites"));
    expect(wrapper.find('[data-slot="profile-helper"]').text()).toBe(i18n().t("profile.helper.favorites"));
    expect(rows(wrapper)).toHaveLength(3);
    const first = rows(wrapper)[0]!;
    expect(first.find('[data-slot="favorite-link"]').text()).toBe(locale === "en" ? "Perfume 1" : "عطر 1");
    expect(first.find('[data-slot="favorite-price"]').text()).toBe(i18n().t("shop.catalog.card.fromPrice", { price: digitsOf("180,001", locale) }));
    const photo = first.find('[data-slot="favorite-photo"]');
    expect(photo.attributes("width")).toBe("64");
    expect(photo.attributes("height")).toBe("72");
    expect(photo.attributes("alt")).toBe("");
    expect(first.find('[data-slot="favorite-remove"]').text()).toBe(i18n().t("profile.favorites.remove"));
    expect(wrapper.find('[data-slot="favorites-show-more"]').exists()).toBe(false);
  });

  it("links the photo and name as one link to the dedicated perfume page", async () => {
    const wrapper = await openFavorites(locale);
    const link = rows(wrapper)[0]!.find('[data-slot="favorite-link"]');
    expect(link.attributes("href")).toBe(`${locale === "en" ? "/en" : ""}/perfume/perfume-1`);
    expect(rows(wrapper)[0]!.findAll("a")).toHaveLength(1);
    // The photo is covered by the same link: the stretched link's pseudo-element sits over the photo and text block.
    expect(link.classes().join(" ")).toContain("after:absolute");
  });

  it("keeps an unavailable perfume linked and adds the red Unavailable label beside the price", async () => {
    items = [item(1, { state: "unavailable" })];
    const wrapper = await openFavorites(locale);
    const row = rows(wrapper)[0]!;
    expect(row.attributes("data-state")).toBe("unavailable");
    expect(row.find('[data-slot="favorite-link"]').exists()).toBe(true);
    expect(row.find('[data-slot="favorite-unavailable"]').text()).toBe(i18n().t("shop.catalog.card.unavailable"));
    expect(row.find('[data-slot="favorite-unavailable"]').classes()).toContain("text-shop-destructive");
    expect(row.find('[data-slot="favorite-price"]').text()).not.toContain(digitsOf("180,001", locale));
  });

  it("shows an archived perfume dimmed, named, not linked, with No longer listed instead of the price, and Remove", async () => {
    items = [item(1, { state: "archived", slug: null, fromPriceToman: null })];
    const wrapper = await openFavorites(locale);
    const row = rows(wrapper)[0]!;
    expect(row.attributes("data-state")).toBe("archived");
    expect(row.find("a").exists()).toBe(false);
    expect(row.find('[data-slot="favorite-name"]').text()).toBe(locale === "en" ? "Perfume 1" : "عطر 1");
    expect(row.find('[data-slot="favorite-archived"]').text()).toBe(i18n().t("profile.favorites.noLongerListed"));
    expect(row.find('[data-slot="favorite-price"]').text()).not.toMatch(/\d/);
    expect(row.find('[data-slot="favorite-photo-frame"]').classes()).toContain("opacity-50");
    expect(row.find('[data-slot="favorite-name"]').element.parentElement!.className).toContain("text-shop-muted");
    expect(row.find('[data-slot="favorite-remove"]').exists()).toBe(true);
  });

  it("draws a perfume without a photo as a placeholder block", async () => {
    items = [item(1, { image: null })];
    const wrapper = await openFavorites(locale);
    expect(rows(wrapper)[0]!.find('[data-slot="favorite-photo"]').exists()).toBe(false);
  });

  it("names each Remove button after its perfume", async () => {
    const wrapper = await openFavorites(locale);
    const names = rows(wrapper).map((row) => row.find('[data-slot="favorite-remove"]').attributes("aria-label"));
    expect(names[0]).toBe(i18n().t("profile.favorites.removeLabel", { name: locale === "en" ? "Perfume 1" : "عطر 1" }));
    expect(new Set(names).size).toBe(3);
  });
});

describe.each(["en", "fa"] as const)("Remove (%s)", (locale) => {
  it("removes the row at once, without confirmation, and moves focus to the next row's Remove", async () => {
    const wrapper = await openFavorites(locale);
    const buttons = () => wrapper.findAll('[data-slot="favorite-remove"]');
    (buttons()[0]!.element as HTMLElement).focus();
    await buttons()[0]!.trigger("click");
    await flushPromises();
    expect(rows(wrapper)).toHaveLength(2);
    expect(wrapper.find('[role="alertdialog"], [role="dialog"]').exists()).toBe(false);
    expect(document.activeElement).toBe(buttons()[0]!.element);
    expect(rows(wrapper)[0]!.attributes("data-perfume-id")).toBe(idOf(2));
    await settle();
    expect(removed).toEqual([idOf(1)]);
    expect(rows(wrapper)).toHaveLength(2);
  });

  it("moves focus to the previous row when the last row is removed", async () => {
    const wrapper = await openFavorites(locale);
    const buttons = () => wrapper.findAll('[data-slot="favorite-remove"]');
    await buttons()[2]!.trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(buttons()[1]!.element);
  });

  it("moves focus to the page heading and shows the empty state when the last favorite is removed", async () => {
    items = [item(1)];
    const wrapper = await openFavorites(locale);
    await wrapper.find('[data-slot="favorite-remove"]').trigger("click");
    await settle();
    expect(document.activeElement).toBe(wrapper.find("h1").element);
    expect(wrapper.find('[data-slot="empty-state"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="empty-state"]').text()).toContain(i18n().t("profile.favorites.empty.title"));
  });

  it("puts the row back with an error toast when the write fails, and the list agrees with the server", async () => {
    removeFails = new Set([idOf(2)]);
    removeDelayMs = 150;
    const wrapper = await openFavorites(locale);
    await wrapper.findAll('[data-slot="favorite-remove"]')[1]!.trigger("click");
    await flushPromises();
    expect(rows(wrapper)).toHaveLength(2); // gone at once, before the server answered
    await new Promise((resolve) => setTimeout(resolve, 400));
    await settle();
    expect(removed).toEqual([idOf(2)]);
    expect(rows(wrapper).map((row) => row.attributes("data-perfume-id"))).toEqual([idOf(1), idOf(2), idOf(3)]);
    expect(document.body.textContent).toContain(i18n().t("profile.favorites.removeFailed"));
  });

  it("drops the perfume from the hearts' lookups at once, so hearts elsewhere are off", async () => {
    const cache = useNuxtApp().$queryClient;
    const key = ["favorites", [idOf(1), idOf(2)].sort().join(",")];
    cache.setQueryData<FavoriteLookupResult>(key, { favoriteIds: [idOf(1), idOf(2)] });
    const wrapper = await openFavorites(locale);
    cache.setQueryData<FavoriteLookupResult>(key, { favoriteIds: [idOf(1), idOf(2)] });
    await wrapper.findAll('[data-slot="favorite-remove"]')[0]!.trigger("click");
    await flushPromises();
    expect(cache.getQueryData<FavoriteLookupResult>(key)?.favoriteIds).toEqual([idOf(2)]);
  });

  it("removes a row of a later batch and keeps the batches intact", async () => {
    items = Array.from({ length: 25 }, (_, i) => item(i + 1));
    const wrapper = await openFavorites(locale);
    await wrapper.find('[data-slot="favorites-show-more"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(25);
    await wrapper.findAll('[data-slot="favorite-remove"]')[22]!.trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(24);
    expect(rows(wrapper).map((row) => row.attributes("data-perfume-id"))).not.toContain(idOf(23));
  });
});

describe.each(["en", "fa"] as const)("Batches, states and refetching (%s)", (locale) => {
  it("lists 20, then 40, then 45 rows newest first with Show more, no duplicates", async () => {
    items = Array.from({ length: 45 }, (_, i) => item(i + 1));
    const wrapper = await openFavorites(locale);
    expect(rows(wrapper)).toHaveLength(20);
    await wrapper.find('[data-slot="favorites-show-more"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(40);
    await wrapper.find('[data-slot="favorites-show-more"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(45);
    expect(wrapper.find('[data-slot="favorites-show-more"]').exists()).toBe(false);
    const ids = rows(wrapper).map((row) => row.attributes("data-perfume-id"));
    expect(new Set(ids).size).toBe(45);
    expect(ids).toEqual(items.map((i) => i.perfumeId));
  });

  it("shows the empty state with a Browse the shop link to the shop", async () => {
    items = [];
    const wrapper = await openFavorites(locale);
    const empty = wrapper.find('[data-slot="empty-state"]');
    expect(empty.attributes("data-kind")).toBe("favorites");
    expect(empty.text()).toContain(i18n().t("profile.favorites.empty.title"));
    expect(empty.text()).toContain(i18n().t("profile.favorites.empty.description"));
    const browse = empty.find('[data-slot="favorites-browse"]');
    expect(browse.text()).toBe(i18n().t("profile.favorites.browse"));
    expect(browse.attributes("href")).toBe(`${locale === "en" ? "/en" : ""}/shop`);
  });

  it("shows an inline Retry when the list cannot be read, keeps the shell, and recovers", async () => {
    itemsFail = "first";
    const wrapper = await openFavorites(locale);
    expect(wrapper.find('[data-slot="profile-error"]').exists()).toBe(true);
    expect(wrapper.find("h1").exists()).toBe(true);
    expect(wrapper.find('[data-slot="profile-nav"]').exists()).toBe(true);
    itemsFail = "no";
    await wrapper.find('[data-slot="profile-retry"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(3);
  });

  it("keeps the rows and offers a retry when a later batch fails", async () => {
    items = Array.from({ length: 25 }, (_, i) => item(i + 1));
    const wrapper = await openFavorites(locale);
    itemsFail = "later";
    await wrapper.find('[data-slot="favorites-show-more"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(20);
    expect(wrapper.text()).toContain(i18n().t("profile.favorites.moreFailed"));
    itemsFail = "no";
    await wrapper.find('[data-slot="profile-retry"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(25);
  });

  it("refetches when the window regains focus, and does not poll", async () => {
    const wrapper = await openFavorites(locale);
    const before = itemCalls.length;
    items = [item(9), ...items];
    // Vue Query's focus manager listens on the window.
    window.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(itemCalls.length).toBeGreaterThan(before);
    expect(rows(wrapper)[0]!.attributes("data-perfume-id")).toBe(idOf(9));
    const after = itemCalls.length;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(itemCalls.length).toBe(after);
  });
});

describe.each(["en", "fa"] as const)("Accessibility (%s)", (locale) => {
  it.each([false, true])("has no axe violations with normal, unavailable and archived rows (dark=%s)", async (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    items = [item(1), item(2, { state: "unavailable" }), item(3, { state: "archived", slug: null, fromPriceToman: null, image: null })];
    const wrapper = await openFavorites(locale);
    expect(await axeViolations(wrapper.element as Element)).toEqual([]);
  });

  it.each([false, true])("has no axe violations in the empty page (dark=%s)", async (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    items = [];
    const wrapper = await openFavorites(locale);
    expect(await axeViolations(wrapper.element as Element)).toEqual([]);
  });

  it("has no axe violations while loading more and after a failed removal", async () => {
    items = Array.from({ length: 25 }, (_, i) => item(i + 1));
    removeFails = new Set([idOf(1)]);
    const wrapper = await openFavorites(locale);
    await wrapper.findAll('[data-slot="favorite-remove"]')[0]!.trigger("click");
    await settle();
    expect(await axeViolations(wrapper.element as Element)).toEqual([]);
  });
});
