import { beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { useAuthSession, useSessionCache, useSignOut } from "~/composables/useAuthSession";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

let payload: unknown = { loggedIn: false };
let logouts = 0;
registerEndpoint("/api/v1/auth/session", () => payload);
registerEndpoint("/api/v1/auth/logout", { method: "POST", handler: () => (logouts += 1, null) });

const Probe = defineComponent({
  setup(_, { expose }) {
    const session = useAuthSession();
    const cache = useSessionCache();
    const signOut = useSignOut();
    expose({ session, cache, signOut });
    return () => h("span", { "data-state": session.state.value });
  },
});

async function mountProbe() {
  const wrapper = await mountSuspended(Probe);
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  return wrapper;
}

describe("useAuthSession", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
  });

  it("reads the session after mount and derives guest", async () => {
    payload = { loggedIn: false };
    const wrapper = await mountProbe();
    expect(wrapper.find("span").attributes("data-state")).toBe("guest");
  });

  it("derives user and admin from the payload", async () => {
    payload = { loggedIn: true, user: { givenName: null, familyName: null, isAdmin: false, permissions: [] } };
    expect((await mountProbe()).find("span").attributes("data-state")).toBe("user");
    useNuxtApp().$queryClient.clear();
    payload = { loggedIn: true, user: { givenName: "A", familyName: null, isAdmin: true, permissions: ["view-users"] } };
    expect((await mountProbe()).find("span").attributes("data-state")).toBe("admin");
  });

  it("flips consumers in place on sign-in and sign-out, without a reload", async () => {
    useNuxtApp().$queryClient.clear();
    payload = { loggedIn: false };
    const wrapper = await mountProbe();
    const vm = wrapper.vm as unknown as { cache: ReturnType<typeof useSessionCache>; signOut: ReturnType<typeof useSignOut> };
    vm.cache.setSession({ loggedIn: true, user: { givenName: null, familyName: null, isAdmin: false, permissions: [] } });
    await flushPromises();
    expect(wrapper.find("span").attributes("data-state")).toBe("user");

    const dialog = useSignInDialogStore();
    dialog.open({ intent: { kind: "checkout", payload: null, returnPath: "/cart" } });
    await vm.signOut.mutateAsync();
    await flushPromises();
    expect(logouts).toBe(1);
    expect(wrapper.find("span").attributes("data-state")).toBe("guest");
    expect(dialog.intent).toBeNull();
  });
});
