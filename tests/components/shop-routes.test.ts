import { describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import { mountSuspended } from "@nuxt/test-utils/runtime";

type Routes = ReturnType<typeof useShopRoutes>;

async function routesFor(locale: "fa" | "en"): Promise<Routes> {
  await useNuxtApp().$i18n.setLocale(locale);
  let routes!: Routes;
  await mountSuspended(
    defineComponent({
      setup() {
        routes = useShopRoutes();
        return () => h("div");
      },
    }),
    { route: locale === "en" ? "/en" : "/" },
  );
  return routes;
}

describe("useShopRoutes profile helpers", () => {
  it("gives Persian visitors unprefixed profile paths", async () => {
    const routes = await routesFor("fa");
    expect(routes.profile()).toBe("/profile");
    expect(routes.addresses()).toBe("/profile/addresses");
    expect(routes.wallet()).toBe("/profile/wallet");
    expect(routes.orders()).toBe("/profile/orders");
    expect(routes.favorites()).toBe("/profile/favorites");
  });

  it("gives English visitors /en/ profile paths", async () => {
    const routes = await routesFor("en");
    expect(routes.profile()).toBe("/en/profile");
    expect(routes.addresses()).toBe("/en/profile/addresses");
    expect(routes.wallet()).toBe("/en/profile/wallet");
    expect(routes.orders()).toBe("/en/profile/orders");
    expect(routes.favorites()).toBe("/en/profile/favorites");
  });
});
