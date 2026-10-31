import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { defineComponent, h } from "vue";
import { LANDING_FEED_KEY, useLandingFeed } from "~/composables/useLandingFeed";

const okSection = { status: "ok", data: {} } as const;
let calls = 0;
let responses: unknown[] = [];
registerEndpoint("/api/v1/public/landing", (event) => {
  const next = responses[Math.min(calls, responses.length - 1)];
  calls += 1;
  if (next === "error") {
    event.node.res.statusCode = 500;
    return { code: "internal_error" };
  }
  return next;
});

const feed = (overrides: Record<string, unknown> = {}) => ({ hero: okSection, offers: okSection, popular: okSection, notes: okSection, faq: okSection, ...overrides });
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};

const Probe = defineComponent({
  setup() {
    const landing = useLandingFeed();
    return () => h("div", { "data-notes": landing.section("notes").status, "data-hero": landing.section("hero").status });
  },
});
const mounted: { unmount: () => void }[] = [];
// A server-rendered visit arrives with the feed already in the query cache (SSR payload hydration).
async function mount(hydrated?: unknown) {
  if (hydrated) useNuxtApp().$queryClient.setQueryData(LANDING_FEED_KEY, hydrated);
  const wrapper = await mountSuspended(Probe);
  mounted.push(wrapper);
  await settle();
  return wrapper;
}

describe("useLandingFeed", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    calls = 0;
  });
  afterEach(() => mounted.splice(0).forEach((wrapper) => wrapper.unmount()));

  it("does not fetch again when the hydrated feed has every section ok", async () => {
    responses = [feed()];
    const wrapper = await mount(feed());
    expect(wrapper.attributes("data-notes")).toBe("ok");
    expect(calls).toBe(0);
  });

  it("re-fetches once after hydration when a section came back failed, and shows the recovered section", async () => {
    responses = [feed()];
    const wrapper = await mount(feed({ notes: { status: "failed" } }));
    expect(calls).toBe(1);
    expect(wrapper.attributes("data-notes")).toBe("ok");
  });

  it("keeps a section failed (and the others intact) when the retry also fails it", async () => {
    responses = [feed({ notes: { status: "failed" } })];
    const wrapper = await mount(feed({ notes: { status: "failed" } }));
    expect(calls).toBe(1);
    expect(wrapper.attributes("data-notes")).toBe("failed");
    expect(wrapper.attributes("data-hero")).toBe("ok");
  });

  it("treats a failed request as every section failed instead of throwing", async () => {
    responses = ["error"];
    const wrapper = await mount();
    expect(wrapper.attributes("data-notes")).toBe("failed");
    expect(wrapper.attributes("data-hero")).toBe("failed");
  });
});
