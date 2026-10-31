import { describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import PromotionRowActions from "~/components/admin/PromotionRowActions.vue";
import type { AdminPromotionRow } from "~~/shared/schemas/admin-promotions";

const row = (usedByOrders: boolean): AdminPromotionRow => ({
  id: "p1",
  title: { fa: "بهار", en: "Spring" },
  percentage: 20,
  startsAt: "2026-06-01T00:00:00.000Z",
  endsAt: "2026-07-01T00:00:00.000Z",
  enabled: true,
  target: { kind: "all", count: 0, value: null },
  status: "active",
  usedByOrders,
  updatedAt: "2026-06-01T00:00:00.000Z",
});

async function items(usedByOrders: boolean) {
  const wrapper = await mountSuspended(PromotionRowActions, { props: { promotion: row(usedByOrders) }, attachTo: document.body });
  await wrapper.get("button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const labels = [...document.body.querySelectorAll('[role="menuitem"]')].map((item) => item.getAttribute("data-variant") ?? "default");
  wrapper.unmount();
  return labels;
}

describe("promotion row actions", () => {
  it("offers Delete for a Promotion no order used", async () => {
    expect(await items(false)).toEqual(["default", "default", "destructive"]);
  });

  it("offers no Delete, but still Disable, once an order line references the Promotion", async () => {
    const labels = await items(true);
    // Edit and Disable remain; the destructive Delete item is gone.
    expect(labels).toEqual(["default", "default"]);
  });
});
