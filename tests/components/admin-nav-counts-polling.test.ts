import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { ADMIN_NAV_COUNTS_KEY, LIVE_INBOX_KEY, LIVE_QUEUE_LIST_KEYS, onAdminNavCountsChange, useAdminNavCounts } from "~/composables/admin/useAdminNavCounts";
import { ADMIN_CANCELLATIONS_KEY } from "~/composables/admin/useAdminCancellationRequests";
import { ADMIN_CONTACT_MESSAGES_KEY } from "~/composables/admin/useAdminContactMessages";
import { ADMIN_INBOX_KEY } from "~/composables/admin/useAdminInbox";
import { ADMIN_ORDERS_KEY } from "~/composables/admin/useAdminOrders";
import { ADMIN_RECONCILIATION_KEY } from "~/composables/admin/useAdminReconciliation";
import { ADMIN_REVIEWS_KEY } from "~/composables/admin/useAdminReviews";
import { useAdminSessionStore } from "~/stores/admin-session";
import type { NavCountsChange } from "~~/shared/utils/admin-live-inbox";

// The live inbox heartbeat (admin-shell spec "nav-counts", issue #435) with fake timers: 20 s polling only while visible, an
// immediate poll on becoming visible, 40 s / 80 s / 2 min backoff keeping the last good counts, and a 401 that ends the session
// and stops polling. A change refreshes the lists of what changed and nothing else.

let answer: { status: number; body: unknown } = { status: 200, body: { inboxUnread: 0, newest: null } };
let requests = 0;
registerEndpoint("/api/v1/admin/nav-counts", (event) => {
  requests += 1;
  if (answer.status !== 200) {
    event.node.res.statusCode = answer.status;
    return { statusCode: answer.status };
  }
  return answer.body;
});

const Probe = defineComponent({
  setup() {
    const { counts } = useAdminNavCounts(computed(() => true));
    return () => h("span", { "data-unread": counts.value.inboxUnread ?? "none" });
  },
});

const setVisibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
};
const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await flushPromises();
};
const item = (id: string) => ({ id, createdAt: "2026-11-07T10:00:00.000Z" });
const ID_A = "0b9f8c1e-3a52-4f6e-9d1a-7c2e5b8a4d10";
const ID_B = "1c0a9d2f-4b63-4a7f-8e2b-8d3f6c9b5e21";

describe("useAdminNavCounts polling", () => {
  let wrapper: Awaited<ReturnType<typeof mountSuspended>> | undefined;
  const mountProbe = async () => {
    wrapper = await mountSuspended(Probe);
    await flushPromises();
    await advance(0);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    useNuxtApp().$queryClient.clear();
    useAdminSessionStore().$reset();
    setVisibility("visible");
    answer = { status: 200, body: { inboxUnread: 2, newest: item(ID_A) } };
    requests = 0;
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    setVisibility("visible");
  });

  it("fetches on mount, then polls every 20 seconds while the tab is visible", async () => {
    await mountProbe();
    expect(requests).toBe(1);
    await advance(19_000);
    expect(requests).toBe(1);
    await advance(1_000);
    expect(requests).toBe(2);
    await advance(20_000);
    expect(requests).toBe(3);
  });

  it("never polls a hidden tab and polls at once when it becomes visible", async () => {
    await mountProbe();
    setVisibility("hidden");
    await advance(5 * 60_000);
    expect(requests).toBe(1);
    setVisibility("visible");
    await advance(0);
    expect(requests).toBe(2);
    await advance(20_000);
    expect(requests).toBe(3);
  });

  it("backs off 40 s, 80 s, then at most 2 minutes after failures, keeps the last good counts, and recovers to 20 s", async () => {
    await mountProbe();
    expect(wrapper!.find("span").attributes("data-unread")).toBe("2");
    answer = { status: 500, body: null };
    await advance(20_000); // poll 2 fails
    expect(requests).toBe(2);
    expect(wrapper!.find("span").attributes("data-unread")).toBe("2");
    await advance(39_000);
    expect(requests).toBe(2);
    await advance(1_000); // 40 s after the first failure
    expect(requests).toBe(3);
    await advance(79_000);
    expect(requests).toBe(3);
    await advance(1_000); // 80 s
    expect(requests).toBe(4);
    await advance(119_000);
    expect(requests).toBe(4);
    await advance(1_000); // 120 s
    expect(requests).toBe(5);
    await advance(120_000); // still 120 s, not more
    expect(requests).toBe(6);
    expect(wrapper!.find("span").attributes("data-unread")).toBe("2");
    answer = { status: 200, body: { inboxUnread: 5, newest: item(ID_A) } };
    await advance(120_000);
    expect(requests).toBe(7);
    expect(wrapper!.find("span").attributes("data-unread")).toBe("5");
    await advance(20_000);
    expect(requests).toBe(8);
  });

  it("shows no counts when the very first answer fails", async () => {
    answer = { status: 500, body: null };
    await mountProbe();
    expect(wrapper!.find("span").attributes("data-unread")).toBe("none");
  });

  it("ends the session once on a 401 and stops polling", async () => {
    await mountProbe();
    answer = { status: 401, body: null };
    await advance(20_000);
    expect(requests).toBe(2);
    expect(useAdminSessionStore().ended).toBe(true);
    await advance(10 * 60_000);
    expect(requests).toBe(2);
  });
});

describe("useAdminNavCounts change detection", () => {
  let wrapper: Awaited<ReturnType<typeof mountSuspended>> | undefined;
  let changes: NavCountsChange[];
  let stop: () => void;
  let invalidated: unknown[][];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const client = useNuxtApp().$queryClient;
    client.clear();
    useAdminSessionStore().$reset();
    setVisibility("visible");
    requests = 0;
    changes = [];
    invalidated = [];
    stop = onAdminNavCountsChange((change) => changes.push(change));
    vi.spyOn(client, "invalidateQueries").mockImplementation(((filters?: { queryKey?: unknown[] }) => {
      if (filters?.queryKey) invalidated.push(filters.queryKey);
      return Promise.resolve();
    }) as never);
  });
  afterEach(() => {
    stop();
    wrapper?.unmount();
    wrapper = undefined;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const mountAndPoll = async (first: unknown, second: unknown) => {
    answer = { status: 200, body: first };
    wrapper = await mountSuspended(Probe);
    await flushPromises();
    await advance(0);
    answer = { status: 200, body: second };
    await advance(20_000);
  };

  it("treats the first answer as a baseline: nothing refreshes", async () => {
    answer = { status: 200, body: { inboxUnread: 3, newest: item(ID_A), ordersNeedingAction: 2 } };
    wrapper = await mountSuspended(Probe);
    await flushPromises();
    await advance(0);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ previous: null, changed: false });
    expect(invalidated).toEqual([]);
  });

  it("refreshes nothing when a poll sees no change", async () => {
    const same = { inboxUnread: 3, newest: item(ID_A), ordersNeedingAction: 2 };
    await mountAndPoll(same, same);
    expect(changes.at(-1)).toMatchObject({ changed: false });
    expect(invalidated).toEqual([]);
  });

  it("refreshes the inbox lists and the changed queue's list when newest moved and a count changed", async () => {
    await mountAndPoll({ inboxUnread: 3, newest: item(ID_A), ordersNeedingAction: 2, pendingReviews: 1 }, { inboxUnread: 4, newest: item(ID_B), ordersNeedingAction: 3, pendingReviews: 1 });
    expect(changes.at(-1)).toMatchObject({ changed: true, newestMoved: true, unreadChanged: true, changedQueues: ["ordersNeedingAction"] });
    expect(invalidated).toEqual([LIVE_INBOX_KEY, [...ADMIN_ORDERS_KEY, "list"]]);
  });

  it("refreshes only the queue that changed, and the inbox when only the unread count moved", async () => {
    await mountAndPoll({ inboxUnread: 3, newest: item(ID_A), pendingReviews: 1, newContactMessages: 0 }, { inboxUnread: 3, newest: item(ID_A), pendingReviews: 1, newContactMessages: 1 });
    expect(invalidated).toEqual([[...ADMIN_CONTACT_MESSAGES_KEY, "list"]]);
  });

  it("refreshes the inbox lists when newest becomes none (the last item was resolved)", async () => {
    await mountAndPoll({ inboxUnread: 1, newest: item(ID_A) }, { inboxUnread: 0, newest: null });
    expect(invalidated).toEqual([LIVE_INBOX_KEY]);
  });

  it("keeps the live list keys equal to the feature composables' list query prefixes", () => {
    expect(LIVE_INBOX_KEY).toEqual(ADMIN_INBOX_KEY);
    expect(LIVE_QUEUE_LIST_KEYS).toEqual({
      ordersNeedingAction: [...ADMIN_ORDERS_KEY, "list"],
      pendingCancellationRequests: [...ADMIN_CANCELLATIONS_KEY, "list"],
      openReconciliationCases: [...ADMIN_RECONCILIATION_KEY, "list"],
      pendingReviews: [...ADMIN_REVIEWS_KEY, "list"],
      newContactMessages: [...ADMIN_CONTACT_MESSAGES_KEY, "list"],
    });
    expect(ADMIN_NAV_COUNTS_KEY).toEqual(["admin", "nav-counts"]);
  });
});
