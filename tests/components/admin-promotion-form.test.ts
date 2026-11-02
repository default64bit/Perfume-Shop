import { describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import PromotionFormDialog from "~/components/admin/PromotionFormDialog.vue";
import { axeViolations } from "./support/axe";

registerEndpoint("/api/v1/admin/promotions/preview-matches", { method: "POST", handler: () => ({ count: 3 }) });
registerEndpoint("/api/v1/admin/options/brands", {
  method: "GET",
  handler: () => ({ items: [{ id: "b1", nameFa: "برند یک", nameEn: "Brand One" }, { id: "b2", nameFa: null, nameEn: "Brand Two" }] }),
});

const body = () => document.body;
const KINDS = ["all", "perfume", "brand", "note", "occasion", "gender", "temperature"];
// Reka tabs activate on mouse down.
const pick = (name: string) => body().querySelectorAll<HTMLElement>('[role="tab"]')[KINDS.indexOf(name)]!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, ctrlKey: false }));

describe("promotion form: Applies to", () => {
  it("scrolls kinds in a carousel, uses radio groups for gender and temperature, and toggles brand choices", async () => {
    const wrapper = await mountSuspended(PromotionFormDialog, { props: { open: true }, attachTo: document.body });
    await flushPromises();
    const tabs = body().querySelectorAll('[role="tab"]');
    expect(tabs).toHaveLength(7);
    expect(body().querySelector('[data-slot="carousel"] [data-slot="promotion-target-kind"]')).not.toBeNull();

    pick("gender");
    await flushPromises();
    const genderRadios = body().querySelectorAll('[data-slot="promotion-gender"] [role="radio"]');
    expect(genderRadios).toHaveLength(3);
    expect(body().querySelector('[data-slot="promotion-gender"] input[type="radio"]')).toBeNull();

    pick("temperature");
    await flushPromises();
    expect(body().querySelectorAll('[data-slot="promotion-temperature"] [role="radio"]')).toHaveLength(2);

    pick("brand");
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 400));
    await flushPromises();
    const rows = body().querySelectorAll<HTMLButtonElement>('[data-slot="promotion-target-options"] button');
    expect(rows).toHaveLength(2);
    rows[0]!.click();
    await flushPromises();
    expect(body().querySelectorAll('[data-slot="promotion-target-selected"] li')).toHaveLength(1);
    expect(rows[0]!.getAttribute("aria-pressed")).toBe("true");
    rows[0]!.click();
    await flushPromises();
    expect(body().querySelector('[data-slot="promotion-target-selected"]')).toBeNull();
    expect(await axeViolations(body().querySelector('[data-slot="promotion-target"]') as HTMLElement)).toEqual([]);
    wrapper.unmount();
  });
});
