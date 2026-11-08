import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import ShopProductGrid from "~/components/shop/ShopProductGrid.vue";
import { AUTH_SESSION_KEY } from "~/composables/useAuthSession";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";

const idOf = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const card = (n: number): ShopPerfumeCard => ({
  id: idOf(n),
  slug: `scent-${n}`,
  name: { fa: `عطر ${n}`, en: `Scent ${n}` },
  image: { url: `https://media.test/${n}.webp`, alt: { fa: `a${n}`, en: `a${n}` }, width: 600, height: 800 },
  fromPriceToman: 180_000,
  listFromPriceToman: 180_000,
  promotionPercentage: null,
  unavailable: false,
  brand: { fa: "برند", en: "Brand" },
  notes: { fa: ["گل"], en: ["Rose"] },
  sizeMl: null,
  rating: { average: null, count: 0 },
});
const items = (count: number) => Array.from({ length: count }, (_, i) => card(i + 1));
const props = (count: number) => ({
  items: items(count), status: "ready" as const, hasNextPage: false, isFetchingNextPage: false, nextPageError: false, hasFilters: false, hasQuery: false, announcement: "",
});

let lookups: string[][] = [];
let favoriteIds = new Set<string>();
let writes: string[] = [];
let failWrites = false;
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: false }));
registerEndpoint("/api/v1/me/favorites", (event) => {
  const ids = String(getQuery(event).ids).split(",");
  lookups.push(ids);
  return { favoriteIds: ids.filter((id) => favoriteIds.has(id)) };
});
for (let n = 1; n <= 72; n += 1) {
  const url = `/api/v1/me/favorites/${idOf(n)}`;
  registerEndpoint(url, {
    method: "PUT",
    handler: (event) => {
      writes.push(`PUT ${n}`);
      event.node.res.statusCode = failWrites ? 500 : 204;
      if (!failWrites) favoriteIds.add(idOf(n));
      return null;
    },
  });
  registerEndpoint(url, {
    method: "DELETE",
    handler: (event) => {
      writes.push(`DELETE ${n}`);
      favoriteIds.delete(idOf(n));
      event.node.res.statusCode = 204;
      return null;
    },
  });
}

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(signedIn: boolean, count: number) {
  useNuxtApp().$queryClient.setQueryData(AUTH_SESSION_KEY, signedIn ? { loggedIn: true, user: { id: "u", phone: "+989121234567", isAdmin: false } } : { loggedIn: false });
  const wrapper = await mountSuspended(ShopProductGrid, { props: props(count), attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type W = Awaited<ReturnType<typeof mount>>;
const hearts = (w: W) => w.findAll("[data-slot='favorite']");
const pressed = (w: W, n: number) => hearts(w)[n - 1]!.attributes("aria-pressed");

describe("shop grid favorites", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    useSignInDialogStore().$reset();
    lookups = [];
    favoriteIds = new Set();
    writes = [];
    failWrites = false;
  });
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
  });

  it("shows an unpressed heart on every card and makes no call for a guest", async () => {
    const wrapper = await mount(false, 5);
    expect(lookups).toEqual([]);
    expect(hearts(wrapper)).toHaveLength(5);
    expect(hearts(wrapper).every((h) => h.attributes("aria-pressed") === "false")).toBe(true);
  });

  it("looks up each loaded batch of 24 on its own and shows later-batch hearts correctly", async () => {
    favoriteIds = new Set([idOf(2), idOf(30), idOf(60)]);
    const wrapper = await mount(true, 72);
    expect(lookups).toHaveLength(3);
    expect(lookups.map((ids) => ids.length)).toEqual([24, 24, 24]);
    for (const [index, ids] of lookups.entries()) {
      expect([...ids].sort()).toEqual(items(72).slice(index * 24, index * 24 + 24).map((i) => i.id).sort());
    }
    expect([pressed(wrapper, 2), pressed(wrapper, 30), pressed(wrapper, 60), pressed(wrapper, 61)]).toEqual(["true", "true", "true", "false"]);
  });

  it("looks up only the new batch when a batch arrives, leaving earlier hearts untouched", async () => {
    favoriteIds = new Set([idOf(3), idOf(40)]);
    const wrapper = await mount(true, 24);
    expect(lookups).toHaveLength(1);
    await wrapper.setProps({ items: items(48) });
    await settle();
    expect(lookups).toHaveLength(2);
    expect(lookups[1]).toEqual(items(48).slice(24).map((i) => i.id).sort());
    expect([pressed(wrapper, 3), pressed(wrapper, 40)]).toEqual(["true", "true"]);
  });

  it("saves on tap at once, removes on the second tap", async () => {
    const wrapper = await mount(true, 30);
    await hearts(wrapper)[27]!.trigger("click");
    expect(pressed(wrapper, 28)).toBe("true");
    await settle();
    expect(writes).toEqual(["PUT 28"]);
    await hearts(wrapper)[27]!.trigger("click");
    expect(pressed(wrapper, 28)).toBe("false");
    await settle();
    expect(writes).toEqual(["PUT 28", "DELETE 28"]);
  });

  it("rolls the heart back when saving fails", async () => {
    failWrites = true;
    const wrapper = await mount(true, 5);
    await hearts(wrapper)[0]!.trigger("click");
    await settle();
    expect(writes).toEqual(["PUT 1"]);
    expect(pressed(wrapper, 1)).toBe("false");
  });

  it("opens the sign-in dialog with a favorite intent for a guest and saves nothing", async () => {
    const wrapper = await mount(false, 5);
    await hearts(wrapper)[2]!.trigger("click");
    await settle();
    const store = useSignInDialogStore();
    expect(store.isOpen).toBe(true);
    expect(store.intent).toMatchObject({ kind: "favorite", payload: { perfumeId: idOf(3) } });
    expect(writes).toEqual([]);
  });
});
