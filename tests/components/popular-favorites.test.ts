import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import LandingPopular from "~/components/shop/LandingPopular.vue";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import { AUTH_SESSION_KEY } from "~/composables/useAuthSession";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";

const ID1 = "0190a000-0000-7000-8000-0000000000a1";
const ID2 = "0190a000-0000-7000-8000-0000000000a2";
const card = (id: string, slug: string): PerfumeCard => ({
  id,
  slug,
  name: { fa: slug, en: slug },
  image: { url: `https://media.test/${slug}.webp`, alt: { fa: slug, en: slug }, width: 600, height: 800 },
  fromPriceToman: 100_000,
  unavailable: false,
});
const initial = { items: [card(ID1, "one"), card(ID2, "two")] };

let lookups: string[] = [];
let favoriteIds: string[] = [];
let writes: string[] = [];
let failWrites = false;
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: false }));
registerEndpoint("/api/v1/me/favorites", (event) => {
  lookups.push(String(getQuery(event).ids));
  return { favoriteIds };
});
for (const id of [ID1, ID2]) {
  registerEndpoint(`/api/v1/me/favorites/${id}`, {
    method: "PUT",
    handler: (event) => {
      writes.push(`PUT ${id}`);
      if (failWrites) event.node.res.statusCode = 500;
      else {
        event.node.res.statusCode = 204;
        if (!favoriteIds.includes(id)) favoriteIds = [...favoriteIds, id];
      }
      return null;
    },
  });
  registerEndpoint(`/api/v1/me/favorites/${id}`, {
    method: "DELETE",
    handler: (event) => {
      writes.push(`DELETE ${id}`);
      favoriteIds = favoriteIds.filter((x) => x !== id);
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
async function mount(signedIn: boolean) {
  const queryClient = useNuxtApp().$queryClient;
  queryClient.setQueryData(AUTH_SESSION_KEY, signedIn ? { loggedIn: true, user: { id: "u", phone: "+989121234567", isAdmin: false } } : { loggedIn: false });
  const wrapper = await mountSuspended(LandingPopular, { props: { initial }, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const hearts = (w: Awaited<ReturnType<typeof mount>>) => w.findAll('[data-slot="favorite"]');

describe("Popular hearts", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    useSignInDialogStore().$reset();
    lookups = [];
    favoriteIds = [];
    writes = [];
    failWrites = false;
  });
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
  });

  it("makes no favorites request for a guest and shows every heart unpressed", async () => {
    const wrapper = await mount(false);
    expect(lookups).toEqual([]);
    expect(hearts(wrapper).map((h) => h.attributes("aria-pressed"))).toEqual(["false", "false"]);
  });

  it("opens the sign-in dialog with a favorite intent for a guest and saves nothing", async () => {
    const wrapper = await mount(false);
    await hearts(wrapper)[1]!.trigger("click");
    await settle();
    const store = useSignInDialogStore();
    expect(store.isOpen).toBe(true);
    expect(store.intent).toMatchObject({ kind: "favorite", payload: { perfumeId: ID2 } });
    expect(writes).toEqual([]);
  });

  it("looks up the visible ids once for a signed-in user and shows the favorited hearts pressed", async () => {
    favoriteIds = [ID2];
    const wrapper = await mount(true);
    expect(lookups).toEqual([[ID1, ID2].sort().join(",")]);
    expect(hearts(wrapper).map((h) => h.attributes("aria-pressed"))).toEqual(["false", "true"]);
  });

  it("saves on first tap and removes on the second, updating the heart at once", async () => {
    const wrapper = await mount(true);
    await hearts(wrapper)[0]!.trigger("click");
    expect(hearts(wrapper)[0]!.attributes("aria-pressed")).toBe("true");
    await settle();
    expect(writes).toEqual([`PUT ${ID1}`]);
    await hearts(wrapper)[0]!.trigger("click");
    expect(hearts(wrapper)[0]!.attributes("aria-pressed")).toBe("false");
    await settle();
    expect(writes).toEqual([`PUT ${ID1}`, `DELETE ${ID1}`]);
  });

  it("puts the heart back when saving fails", async () => {
    failWrites = true;
    const wrapper = await mount(true);
    await hearts(wrapper)[0]!.trigger("click");
    await settle();
    expect(writes).toEqual([`PUT ${ID1}`]);
    expect(hearts(wrapper)[0]!.attributes("aria-pressed")).toBe("false");
  });
});
