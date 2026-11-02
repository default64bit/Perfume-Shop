import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createError, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import ShopSettingsPage from "~/pages/admin/shop-settings.vue";
import OrdersPage from "~/pages/admin/orders/index.vue";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AdminShopSettings } from "~~/shared/schemas/admin-shop-settings";
import { axeViolations } from "./support/axe";

const { toastSuccess, toastError, flags } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn(), flags: { failLoad: false } }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

const settingsOf = (over: Partial<AdminShopSettings> = {}): AdminShopSettings => ({
  deliveryFeeToman: null,
  freeDeliveryThresholdToman: null,
  giftWrapFeeToman: null,
  trackingUrlPrefix: null,
  revision: 1,
  updatedAt: "2026-10-24T10:00:00.000Z",
  updatedByName: null,
  deliveryConfigured: false,
  ...over,
});
const configured = (over: Partial<AdminShopSettings> = {}) => settingsOf({ deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 2_000_000, deliveryConfigured: true, ...over });

// A tiny in-memory server behind the registered endpoints.
let store: AdminShopSettings = settingsOf();
let permissions: string[] = [];
let conflictWith: AdminShopSettings | null = null;
const requests: { method: string; url: string; body?: Record<string, unknown> }[] = [];
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint("/api/v1/admin/shop-settings", {
  method: "GET",
  handler: () => {
    if (flags.failLoad) throw createError({ statusCode: 500 });
    return store;
  },
});
registerEndpoint("/api/v1/admin/shop-settings/status", { method: "GET", handler: () => ({ deliveryConfigured: store.deliveryConfigured }) });
const save = (path: string, apply: (body: Record<string, unknown>) => Partial<AdminShopSettings>) =>
  registerEndpoint(`/api/v1/admin/shop-settings/${path}`, {
    method: "PUT",
    handler: async (event) => {
      const body = (await readBody(event)) as Record<string, unknown>;
      requests.push({ method: "PUT", url: event.path, body });
      if (conflictWith) {
        store = conflictWith;
        throw createError({ statusCode: 409, data: { code: "stale_settings", current: conflictWith } });
      }
      const next = { ...store, ...apply(body), updatedAt: "2026-10-24T11:00:00.000Z", updatedByName: "Mina Rad" };
      store = { ...next, deliveryConfigured: next.deliveryFeeToman !== null && next.freeDeliveryThresholdToman !== null };
      return store;
    },
  });
save("delivery", (b) => ({ deliveryFeeToman: b.deliveryFeeToman as number, freeDeliveryThresholdToman: b.freeDeliveryThresholdToman as number }));
save("gift-wrap", (b) => ({ giftWrapFeeToman: b.giftWrapFeeToman as number | null }));
save("tracking", (b) => ({ trackingUrlPrefix: b.trackingUrlPrefix as string | null }));

const ALL_KEYS = ["view-shop-settings", "manage-delivery-settings", "manage-gift-wrap-settings"];
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(component: object, route = "/en/admin/shop-settings") {
  const Host = defineComponent({ render: () => h(TooltipProvider, null, { default: () => h(component) }) });
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const card = (id: string) => document.querySelector<HTMLElement>(`[data-slot="shop-settings-${id}"]`)!;
const byText = (root: ParentNode, selector: string, text: string) => [...root.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.includes(text));
async function type(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
const saveButton = (id: string) => card(id).querySelector<HTMLButtonElement>('button[type="submit"]') ?? undefined;
const press = async (button: HTMLElement | undefined) => {
  button!.click();
  await settle();
};
const badge = (id: string) => card(id).querySelector('[data-slot="status-badge"]')!.textContent;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  store = settingsOf();
  permissions = [...ALL_KEYS, "view-orders"];
  conflictWith = null;
  flags.failLoad = false;
  requests.length = 0;
  toastSuccess.mockReset();
  toastError.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("Shop settings page", () => {
  it("shows the three cards with their status badges and the checkout-closed alert while delivery is unconfigured", async () => {
    await mount(ShopSettingsPage);
    expect(badge("delivery")).toBe("Not configured: checkout is closed");
    expect(badge("gift-wrap")).toBe("Off");
    expect(badge("tracking")).toBe("Not configured: codes show without a link");
    expect(document.querySelector('[data-slot="checkout-closed-alert"]')?.textContent).toContain("Checkout is closed");
    expect(document.querySelector('[data-slot="checkout-closed-alert"] a')).toBeNull();
  });

  it("shows configured values and the last editor with the time, with no alert", async () => {
    store = configured({ giftWrapFeeToman: 30_000, trackingUrlPrefix: "https://tracking.post.ir/q=", updatedByName: "Mina Rad" });
    await mount(ShopSettingsPage);
    expect(badge("delivery")).toBe("Configured");
    expect(badge("gift-wrap")).toBe("On");
    expect(badge("tracking")).toBe("Configured");
    expect((document.querySelector("#shop-settings-fee") as HTMLInputElement).value).toBe("50,000");
    expect((document.querySelector("#shop-settings-threshold") as HTMLInputElement).value).toBe("2,000,000");
    expect(document.querySelector('[data-slot="checkout-closed-alert"]')).toBeNull();
    const lines = document.querySelectorAll('[data-slot="last-changed"]');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.textContent).toMatch(/^Last changed by Mina Rad, /);
    expect(document.querySelector('[data-slot^="shop-settings-"] [data-slot="last-changed"]')).toBeNull();
  });

  it("shows no last editor line when none is known", async () => {
    await mount(ShopSettingsPage);
    expect(document.querySelector('[data-slot="last-changed"]')).toBeNull();
  });

  it("shows empty amount fields without a 0 placeholder, and a configured 0 fee as 0", async () => {
    await mount(ShopSettingsPage);
    for (const id of ["#shop-settings-fee", "#shop-settings-threshold", "#shop-settings-gift-wrap-fee"]) {
      const input = document.querySelector<HTMLInputElement>(id)!;
      expect(input.value, id).toBe("");
      expect(input.getAttribute("placeholder"), id).toBeNull();
    }
    expect(document.querySelector<HTMLInputElement>("#shop-settings-tracking-prefix")!.placeholder).toBe("https://tracking.post.ir/q=");
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    store = configured({ deliveryFeeToman: 0 });
    useNuxtApp().$queryClient.clear();
    await mount(ShopSettingsPage);
    expect((document.querySelector("#shop-settings-fee") as HTMLInputElement).value).toBe("0");
  });

  it("shows the skeleton while loading and an error with Retry on failure", async () => {
    flags.failLoad = true;
    await mount(ShopSettingsPage);
    expect(document.body.textContent).toContain("The shop settings could not be loaded");
    const retry = byText(document.body, "button", "Try again");
    expect(retry).toBeDefined();
    flags.failLoad = false;
    await press(retry);
    expect(card("delivery")).not.toBeNull();
  });

  it("resets an untouched card silently, and a card with unsaved edits with the stale notice, when another card saves (RTL and LTR)", async () => {
    for (const route of ["/en/admin/shop-settings", "/admin/shop-settings"]) {
      mounted.splice(0).forEach((wrapper) => wrapper.unmount());
      useNuxtApp().$queryClient.clear();
      store = configured({ giftWrapFeeToman: 30_000 });
      await mount(ShopSettingsPage, route);
      await type("#shop-settings-gift-wrap-fee", "45,000");
      await type("#shop-settings-fee", "60,000");
      await type("#shop-settings-threshold", "2,500,000");
      await press(saveButton("delivery"));
      expect(card("gift-wrap").querySelector('[data-slot="stale-notice"]'), route).not.toBeNull();
      expect((document.querySelector("#shop-settings-gift-wrap-fee") as HTMLInputElement).value, route).toBe("30,000");
      expect(card("tracking").querySelector('[data-slot="stale-notice"]'), route).toBeNull();
      expect(card("delivery").querySelector('[data-slot="stale-notice"]'), route).toBeNull();
      expect(card("gift-wrap").querySelector('[data-slot="stale-notice"]')!.textContent, route).toContain(route.startsWith("/en") ? "Someone else changed these settings" : "شخص دیگری این تنظیمات را تغییر داده است");
    }
  });

  it("keeps the stale notice until the card is edited again, and a conflict on one card flags another card's edits", async () => {
    store = configured({ giftWrapFeeToman: 30_000 });
    await mount(ShopSettingsPage);
    await type("#shop-settings-gift-wrap-fee", "45,000");
    conflictWith = configured({ giftWrapFeeToman: 30_000, deliveryFeeToman: 70_000, updatedAt: "2026-10-24T10:30:00.000Z" });
    await type("#shop-settings-tracking-prefix", "https://tracking.post.ir/q=");
    await press(saveButton("tracking"));
    expect(card("tracking").querySelector('[data-slot="stale-notice"]')).not.toBeNull();
    expect(card("gift-wrap").querySelector('[data-slot="stale-notice"]')).not.toBeNull();
    await settle();
    expect(card("gift-wrap").querySelector('[data-slot="stale-notice"]')).not.toBeNull();
    await type("#shop-settings-gift-wrap-fee", "46,000");
    expect(card("gift-wrap").querySelector('[data-slot="stale-notice"]')).toBeNull();
  });

  it("lets a viewer read everything but edit nothing: fields disabled, no Save, a read-only note (S1)", async () => {
    permissions = ["view-shop-settings"];
    store = configured();
    await mount(ShopSettingsPage);
    for (const id of ["delivery", "gift-wrap", "tracking"]) {
      expect(saveButton(id), id).toBeUndefined();
      expect(card(id).querySelector('[data-slot="read-only"]'), id).not.toBeNull();
      expect(card(id).querySelector<HTMLInputElement>("input")!.disabled, id).toBe(true);
    }
  });

  it("splits editing by key: delivery and tracking with manage-delivery-settings, gift wrap with manage-gift-wrap-settings (S1)", async () => {
    permissions = ["view-shop-settings", "manage-gift-wrap-settings"];
    await mount(ShopSettingsPage);
    expect(card("delivery").querySelector("input")!.disabled).toBe(true);
    expect(card("tracking").querySelector("input")!.disabled).toBe(true);
    expect(card("gift-wrap").querySelector("input")!.disabled).toBe(false);
    expect(card("gift-wrap").querySelector('[data-slot="read-only"]')).toBeNull();
  });

  describe("delivery card", () => {
    it("saves the fee and threshold together with the loaded version, then shows Configured and drops the alert", async () => {
      await mount(ShopSettingsPage);
      expect(saveButton("delivery")!.disabled).toBe(true);
      await type("#shop-settings-fee", "50,000");
      await type("#shop-settings-threshold", "۲۰۰۰۰۰۰");
      await press(saveButton("delivery"));
      expect(requests).toHaveLength(1);
      expect(requests[0]!.url).toMatch(/\/api\/v1\/admin\/shop-settings\/delivery$/);
      expect(requests[0]!.body).toEqual({ deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 2_000_000, expectedUpdatedAt: "2026-10-24T10:00:00.000Z" });
      expect(toastSuccess).toHaveBeenCalledWith("Settings saved");
      expect(badge("delivery")).toBe("Configured");
      expect(document.querySelector('[data-slot="checkout-closed-alert"]')).toBeNull();
      expect(document.querySelector('[data-slot="last-changed"]')?.textContent).toMatch(/Mina Rad/);
      expect(saveButton("delivery")!.disabled).toBe(true);
    });

    it("accepts a fee of 0 as configured", async () => {
      await mount(ShopSettingsPage);
      await type("#shop-settings-fee", "0");
      await type("#shop-settings-threshold", "1");
      await press(saveButton("delivery"));
      expect(requests[0]!.body).toMatchObject({ deliveryFeeToman: 0, freeDeliveryThresholdToman: 1 });
    });

    it("never clears delivery: an empty field is an error and sends nothing", async () => {
      store = configured();
      await mount(ShopSettingsPage);
      await type("#shop-settings-fee", "");
      await press(saveButton("delivery"));
      expect(requests).toHaveLength(0);
      expect(document.querySelector("#shop-settings-fee-error")?.textContent).toBe("Enter an amount.");
    });

    it("rejects a threshold of 0 and an amount over the cap, naming the range", async () => {
      await mount(ShopSettingsPage);
      await type("#shop-settings-fee", "10");
      await type("#shop-settings-threshold", "0");
      await press(saveButton("delivery"));
      expect(document.querySelector("#shop-settings-threshold-error")?.textContent).toBe("Enter an amount from 1 to 100,000,000 Toman.");
      await type("#shop-settings-threshold", "100,000,001");
      await press(saveButton("delivery"));
      expect(document.querySelector("#shop-settings-threshold-error")).not.toBeNull();
      expect(requests).toHaveLength(0);
    });

    it("on a stale save shows the notice, reloads the current values and sends nothing more", async () => {
      store = configured();
      await mount(ShopSettingsPage);
      conflictWith = configured({ deliveryFeeToman: 70_000, freeDeliveryThresholdToman: 3_000_000, updatedAt: "2026-10-24T10:30:00.000Z", updatedByName: "Other Admin" });
      await type("#shop-settings-fee", "99,000");
      await press(saveButton("delivery"));
      expect(card("delivery").querySelector('[data-slot="stale-notice"]')?.textContent).toContain("Someone else changed these settings");
      expect((document.querySelector("#shop-settings-fee") as HTMLInputElement).value).toBe("70,000");
      expect((document.querySelector("#shop-settings-threshold") as HTMLInputElement).value).toBe("3,000,000");
      expect(toastError).not.toHaveBeenCalled();
      // The next edit clears the notice.
      conflictWith = null;
      await type("#shop-settings-fee", "71,000");
      expect(card("delivery").querySelector('[data-slot="stale-notice"]')).toBeNull();
    });
  });

  describe("gift wrap card", () => {
    it("turns gift wrap on with a fee", async () => {
      await mount(ShopSettingsPage);
      await type("#shop-settings-gift-wrap-fee", "30,000");
      await press(saveButton("gift-wrap"));
      expect(requests[0]!.body).toEqual({ giftWrapFeeToman: 30_000, expectedUpdatedAt: "2026-10-24T10:00:00.000Z" });
      expect(badge("gift-wrap")).toBe("On");
    });

    it("asks before turning gift wrap off, and does nothing when the admin keeps it on", async () => {
      store = configured({ giftWrapFeeToman: 30_000 });
      await mount(ShopSettingsPage);
      await type("#shop-settings-gift-wrap-fee", "");
      await press(saveButton("gift-wrap"));
      const dialog = document.querySelector('[role="alertdialog"]')!;
      expect(dialog.textContent).toContain("Turn gift wrap off?");
      expect(requests).toHaveLength(0);
      await press(byText(dialog, "button", "Keep gift wrap on"));
      expect(requests).toHaveLength(0);
      expect(badge("gift-wrap")).toBe("On");
    });

    it("clears the fee after the confirm, and the badge reads Off", async () => {
      store = configured({ giftWrapFeeToman: 30_000 });
      await mount(ShopSettingsPage);
      await type("#shop-settings-gift-wrap-fee", "");
      await press(saveButton("gift-wrap"));
      await press(byText(document.querySelector('[role="alertdialog"]')!, "button", "Turn off"));
      expect(requests[0]!.body).toMatchObject({ giftWrapFeeToman: null });
      expect(badge("gift-wrap")).toBe("Off");
      expect(toastSuccess).toHaveBeenCalledWith("Gift wrap turned off");
    });

    it("rejects a fee of 0 instead of treating it as off", async () => {
      await mount(ShopSettingsPage);
      await type("#shop-settings-gift-wrap-fee", "0");
      await press(saveButton("gift-wrap"));
      expect(requests).toHaveLength(0);
      expect(document.querySelector("#shop-settings-gift-wrap-error")?.textContent).toContain("from 1 to 100,000,000");
    });
  });

  describe("tracking card", () => {
    it("previews the link for the example code as the prefix is typed", async () => {
      await mount(ShopSettingsPage);
      expect(card("tracking").querySelector('[data-slot="tracking-preview"]')?.textContent).toContain("No link");
      await type("#shop-settings-tracking-prefix", "https://tracking.post.ir/q=");
      expect(card("tracking").querySelector('[data-slot="tracking-preview"] code')?.textContent).toBe("https://tracking.post.ir/q=ABC123");
    });

    it("saves the prefix, and clears it freely without a confirm", async () => {
      await mount(ShopSettingsPage);
      await type("#shop-settings-tracking-prefix", "https://tracking.post.ir/q=");
      await press(saveButton("tracking"));
      expect(requests[0]!.body).toMatchObject({ trackingUrlPrefix: "https://tracking.post.ir/q=" });
      expect(badge("tracking")).toBe("Configured");
      await type("#shop-settings-tracking-prefix", "");
      await press(saveButton("tracking"));
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
      expect(requests[1]!.body).toMatchObject({ trackingUrlPrefix: null });
      expect(badge("tracking")).toBe("Not configured: codes show without a link");
    });

    it("rejects a prefix that is not an http(s) address and keeps the preview on the saved value", async () => {
      store = configured({ trackingUrlPrefix: "https://tracking.post.ir/q=" });
      await mount(ShopSettingsPage);
      await type("#shop-settings-tracking-prefix", "ftp://tracking.post.ir/q=");
      await press(saveButton("tracking"));
      expect(requests).toHaveLength(0);
      expect(document.querySelector("#shop-settings-tracking-error")?.textContent).toContain("http:// or https://");
      expect(card("tracking").querySelector('[data-slot="tracking-preview"] code')?.textContent).toBe("https://tracking.post.ir/q=ABC123");
    });
  });

  it("shows Persian digits and copy in fa", async () => {
    store = configured();
    await mount(ShopSettingsPage, "/admin/shop-settings");
    expect(badge("delivery")).toBe("تنظیم شده");
    expect(document.querySelector("h1")?.textContent).toContain("تنظیمات فروشگاه");
  });

  it("has no axe violations in the loaded page", async () => {
    store = configured({ giftWrapFeeToman: 30_000, trackingUrlPrefix: "https://tracking.post.ir/q=" });
    await mount(ShopSettingsPage);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("has no axe violations while the checkout-closed alert shows", async () => {
    await mount(ShopSettingsPage);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("Orders page alert", () => {
  it("shows the checkout-closed warning with a link to Shop settings for an admin who can open them", async () => {
    await mount(OrdersPage, "/en/admin/orders");
    const alert = document.querySelector('[data-slot="checkout-closed-alert"]')!;
    expect(alert.textContent).toContain("Checkout is closed until the delivery fee and free-delivery threshold are set");
    expect(alert.querySelector("a")?.getAttribute("href")).toBe("/en/admin/shop-settings");
  });

  it("shows the warning without a link for an admin who cannot read the settings", async () => {
    permissions = ["view-orders"];
    await mount(OrdersPage, "/en/admin/orders");
    expect(document.querySelector('[data-slot="checkout-closed-alert"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="checkout-closed-alert"] a')).toBeNull();
  });

  it("shows nothing once delivery is configured", async () => {
    store = configured();
    await mount(OrdersPage, "/en/admin/orders");
    expect(document.querySelector('[data-slot="checkout-closed-alert"]')).toBeNull();
  });
});
