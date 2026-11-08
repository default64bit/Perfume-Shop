import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createError, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DashboardPage from "~/pages/admin/index.vue";
import type { DashboardPreferences } from "~~/shared/schemas/admin-dashboard";
import { axeViolations } from "./support/axe";

// Customize mode and the Chart style picker on the Dashboard (admin-dashboard spec "Customize mode", "Fill",
// "Chart style picker"), in Persian and English: the toolbar, the Move menu as the keyboard path with its
// announcement and kept focus, resize, Fill, remove, Cancel, Save, Reset, a stale save and the draft surviving a refetch.
let preferences: DashboardPreferences;
let arrangementPut: { status: "ok" | "fail" | "stale"; bodies: Array<Record<string, unknown>> };
let arrangementDelete: { calls: number };
let chartStyle: { status: "ok" | "fail"; bodies: Array<Record<string, unknown>> };

const SAVED: DashboardPreferences = {
  modules: [
    { key: "needs-attention", width: "full", fill: false },
    { key: "sales-summary", width: "third", fill: false },
    { key: "sales-trend", width: "full", fill: false },
    { key: "reviews", width: "half", fill: false },
  ],
  isDefault: false,
  ranges: { "sales-summary": "today", "sales-trend": "last-30-days", reviews: "last-30-days" },
  chartStyle: "soft",
  arrangementUpdatedAt: "2026-10-30T10:00:00.000Z",
  pickerModules: ["needs-attention", "sales-summary", "sales-trend", "reviews"],
};

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-orders", "moderate-reviews"] } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => preferences);
registerEndpoint("/api/v1/admin/account/dashboard/arrangement", {
  method: "PUT",
  handler: async (event) => {
    arrangementPut.bodies.push(await readBody(event));
    if (arrangementPut.status === "stale") throw createError({ statusCode: 409, data: { code: "stale_layout" } });
    if (arrangementPut.status === "fail") throw createError({ statusCode: 500, data: { code: "internal_error" } });
    const saved = arrangementPut.bodies.at(-1)!;
    return { ...preferences, modules: saved.modules, isDefault: false, arrangementUpdatedAt: "2026-10-31T10:00:00.000Z" };
  },
});
registerEndpoint("/api/v1/admin/account/dashboard/arrangement", {
  method: "DELETE",
  handler: () => {
    arrangementDelete.calls += 1;
    return { ...preferences, isDefault: true, arrangementUpdatedAt: "2026-10-31T11:00:00.000Z" };
  },
});
registerEndpoint("/api/v1/admin/account/dashboard/chart-style", {
  method: "PUT",
  handler: async (event) => {
    chartStyle.bodies.push(await readBody(event));
    if (chartStyle.status === "fail") throw createError({ statusCode: 500, data: { code: "internal_error" } });
    return chartStyle.bodies.at(-1);
  },
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openDashboard(locale: "fa" | "en") {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(DashboardPage, { attachTo: document.body, route: locale === "en" ? "/en/admin" : "/admin" });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const i18n = () => useNuxtApp().$i18n;
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const slot = (name: string) => $(`[data-slot="${name}"]`);
const item = (key: string) => $(`[data-slot="dashboard-grid"] > [data-module="${key}"]`)!;
const order = () => [...document.querySelectorAll<HTMLElement>('[data-slot="dashboard-grid"] > li')].map((li) => li.dataset.module);
const press = async (element: Element, key = "Enter") => {
  element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  await settle();
};
const customize = async () => {
  slot("dashboard-customize")!.click();
  await settle();
};
const moveVia = async (key: string, direction: string) => {
  await press(item(key).querySelector('[data-slot="dashboard-move-trigger"]')!);
  $(`[data-move="${direction}"]`)!.click();
  await settle();
};

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  preferences = SAVED;
  arrangementPut = { status: "ok", bodies: [] };
  arrangementDelete = { calls: 0 };
  chartStyle = { status: "ok", bodies: [] };
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Dashboard · Customize (%s)", (locale) => {
  const digits = (text: string) => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : text);
  const title = (key: string) => i18n().t(`admin.dashboard.modules.${key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`);

  it("shows Customize and Chart style, and an edit bar with Choose modules, Reset, Cancel and Save", async () => {
    await openDashboard(locale);
    expect(slot("dashboard-customize")!.textContent).toContain(i18n().t("admin.dashboard.customize.button"));
    expect(slot("chart-style-trigger")).not.toBeNull();
    expect(slot("dashboard-edit-bar")).toBeNull();
    await customize();
    const bar = slot("dashboard-edit-bar")!;
    expect(bar.className).toContain("sticky");
    expect(bar.className).toContain("top-14"); // below the admin top bar
    expect([...bar.querySelectorAll("button")].map((b) => b.textContent!.trim())).toEqual(
      ["chooseModules", "reset", "cancel", "save"].map((k) => i18n().t(`admin.dashboard.customize.${k}`)),
    );
    expect(slot("dashboard-choose-modules")!.hasAttribute("disabled")).toBe(false);
    expect(slot("dashboard-customize")).toBeNull();
  });

  it("gives each module a toolbar (Move, size, Fill) and a remove button; Needs attention gets a lock, a size and Fill only", async () => {
    await openDashboard(locale);
    await customize();
    const grid = slot("dashboard-grid")!;
    expect(grid.dataset.editing).toBe("true");
    expect(grid.querySelectorAll('[data-slot="dashboard-edit-toolbar"]')).toHaveLength(4);
    const attention = item("needs-attention");
    expect(attention.querySelector('[data-slot="dashboard-lock"]')).not.toBeNull();
    for (const missing of ["dashboard-move-trigger", "dashboard-remove"]) expect(attention.querySelector(`[data-slot="${missing}"]`)).toBeNull();
    for (const present of ["dashboard-size-trigger", "dashboard-fill"]) expect(attention.querySelector(`[data-slot="${present}"]`)).not.toBeNull();
    const reviews = item("reviews");
    for (const present of ["dashboard-move-trigger", "dashboard-size-trigger", "dashboard-fill", "dashboard-remove"]) expect(reviews.querySelector(`[data-slot="${present}"]`)).not.toBeNull();
    expect(reviews.querySelector('[data-slot="dashboard-remove"]')!.className).toContain("rounded-full");
    expect(reviews.querySelector('[data-slot="dashboard-remove"]')!.getAttribute("aria-label")).toBe(i18n().t("admin.dashboard.customize.remove", { module: title("reviews") }));
    // The toolbar comes before the module's title.
    expect(reviews.querySelector('[data-slot="dashboard-edit-toolbar"]')!.compareDocumentPosition(reviews.querySelector("h2")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("moves a module with the Move menu, announces it in the admin's language and keeps focus on the Move button", async () => {
    await openDashboard(locale);
    await customize();
    await moveVia("reviews", "earlier");
    expect(order()).toEqual(["needs-attention", "sales-summary", "reviews", "sales-trend"]);
    expect(slot("dashboard-announcement")!.textContent).toBe(i18n().t("admin.dashboard.customize.moved", { module: title("reviews"), position: digits("3"), total: digits("4") }));
    expect(document.activeElement).toBe(item("reviews").querySelector('[data-slot="dashboard-move-trigger"]'));
    await moveVia("reviews", "start");
    expect(order()).toEqual(["needs-attention", "reviews", "sales-summary", "sales-trend"]);
    expect(slot("dashboard-announcement")!.textContent).toContain(digits("2"));
    await moveVia("reviews", "end");
    expect(order().at(-1)).toBe("reviews");
  });

  it("disables the moves that would change nothing, and nothing moves before Needs attention", async () => {
    await openDashboard(locale);
    await customize();
    await press(item("sales-summary").querySelector('[data-slot="dashboard-move-trigger"]')!);
    expect($('[data-move="start"]')!.hasAttribute("data-disabled")).toBe(true);
    expect($('[data-move="earlier"]')!.hasAttribute("data-disabled")).toBe(true);
    expect($('[data-move="later"]')!.hasAttribute("data-disabled")).toBe(false);
  });

  it("offers a module only its allowed widths, resizes it, and spreads a Fill module over its row's gap", async () => {
    await openDashboard(locale);
    await customize();
    await press(item("sales-trend").querySelector('[data-slot="dashboard-size-trigger"]')!);
    expect([...document.querySelectorAll('[data-slot="dashboard-size-menu"] [data-width]')].map((el) => (el as HTMLElement).dataset.width)).toEqual(["half", "full"]);
    $('[data-slot="dashboard-size-menu"] [data-width="half"]')!.click();
    await settle();
    expect(item("sales-trend").dataset.width).toBe("half");
    expect(item("sales-trend").className).toContain("lg:col-span-3");
    // Sales summary (⅓) + Sales trend (½) leaves one desktop column; Fill gives it to the ⅓ module.
    expect(item("sales-summary").className).toContain("lg:col-span-2");
    item("sales-summary").querySelector<HTMLElement>('[data-slot="dashboard-fill"]')!.click();
    await settle();
    expect(item("sales-summary").dataset.fill).toBe("true");
    expect(item("sales-summary").className).toContain("lg:col-span-3");
  });

  it("removes a module from the draft", async () => {
    await openDashboard(locale);
    await customize();
    item("reviews").querySelector<HTMLElement>('[data-slot="dashboard-remove"]')!.click();
    await settle();
    expect(order()).toEqual(["needs-attention", "sales-summary", "sales-trend"]);
    expect(slot("dashboard-announcement")!.textContent).toBe(i18n().t("admin.dashboard.customize.removed", { module: title("reviews") }));
  });

  it("Cancel discards the draft and sends nothing", async () => {
    await openDashboard(locale);
    await customize();
    item("reviews").querySelector<HTMLElement>('[data-slot="dashboard-remove"]')!.click();
    await moveVia("sales-summary", "later");
    slot("dashboard-cancel")!.click();
    await settle();
    expect(slot("dashboard-edit-bar")).toBeNull();
    expect(order()).toEqual(["needs-attention", "sales-summary", "sales-trend", "reviews"]);
    expect(arrangementPut.bodies).toEqual([]);
    expect(arrangementDelete.calls).toBe(0);
  });

  it("Save sends the draft with the version it loaded, leaves Customize and shows the saved layout", async () => {
    await openDashboard(locale);
    await customize();
    await moveVia("reviews", "start");
    slot("dashboard-save")!.click();
    await settle();
    expect(arrangementPut.bodies).toEqual([
      {
        modules: [
          { key: "needs-attention", width: "full", fill: false },
          { key: "reviews", width: "half", fill: false },
          { key: "sales-summary", width: "third", fill: false },
          { key: "sales-trend", width: "full", fill: false },
        ],
        expectedUpdatedAt: "2026-10-30T10:00:00.000Z",
      },
    ]);
    expect(slot("dashboard-edit-bar")).toBeNull();
    expect(order()).toEqual(["needs-attention", "reviews", "sales-summary", "sales-trend"]);
  });

  it("Save with nothing changed leaves Customize without a request", async () => {
    await openDashboard(locale);
    await customize();
    slot("dashboard-save")!.click();
    await settle();
    expect(slot("dashboard-edit-bar")).toBeNull();
    expect(arrangementPut.bodies).toEqual([]);
  });

  it("stays in Customize with the error when Save fails, and keeps the draft", async () => {
    arrangementPut.status = "fail";
    await openDashboard(locale);
    await customize();
    await moveVia("reviews", "start");
    slot("dashboard-save")!.click();
    await settle();
    expect(slot("dashboard-edit-bar")).not.toBeNull();
    expect(slot("dashboard-save-error")!.textContent).toBe(i18n().t("admin.dashboard.customize.saveFailed"));
    expect(order()).toEqual(["needs-attention", "reviews", "sales-summary", "sales-trend"]);
    expect(slot("dashboard-save")!.hasAttribute("disabled")).toBe(false);
  });

  it("says the Dashboard was changed on another device after a stale save, and Load latest shows what was saved there", async () => {
    arrangementPut.status = "stale";
    await openDashboard(locale);
    await customize();
    await moveVia("reviews", "start");
    slot("dashboard-save")!.click();
    await settle();
    expect(slot("dashboard-stale")!.textContent).toContain(i18n().t("admin.dashboard.customize.stale"));
    expect(slot("dashboard-save-error")).toBeNull();
    preferences = { ...SAVED, modules: [SAVED.modules[0]!, SAVED.modules[2]!], arrangementUpdatedAt: "2026-10-31T09:00:00.000Z" };
    slot("dashboard-load-latest")!.click();
    await settle();
    expect(slot("dashboard-edit-bar")).toBeNull();
    expect(order()).toEqual(["needs-attention", "sales-trend"]);
  });

  it("Reset to default asks first, changes the draft only, and an unchanged Reset is saved as a DELETE", async () => {
    await openDashboard(locale);
    await customize();
    slot("dashboard-reset")!.click();
    await settle();
    expect($('[role="alertdialog"]')).not.toBeNull();
    $('[role="alertdialog"] [data-slot="alert-dialog-cancel"]')!.click();
    await settle();
    expect(order()).toEqual(["needs-attention", "sales-summary", "sales-trend", "reviews"]);
    slot("dashboard-reset")!.click();
    await settle();
    slot("dashboard-reset-confirm")!.click();
    await settle();
    // The default for view-orders + moderate-reviews: Needs attention, Sales summary, Order pipeline, Payment health, Sales trend, Top perfumes, Customers, Reviews.
    expect(order()).toEqual(["needs-attention", "sales-summary", "order-pipeline", "payment-health", "sales-trend", "top-perfumes", "customers", "reviews"]);
    expect(arrangementDelete.calls).toBe(0);
    slot("dashboard-save")!.click();
    await settle();
    expect(arrangementDelete.calls).toBe(1);
    expect(arrangementPut.bodies).toEqual([]);
    expect(slot("dashboard-edit-bar")).toBeNull();
  });

  it("saves a Reset that was edited afterwards as a PUT of the draft", async () => {
    await openDashboard(locale);
    await customize();
    slot("dashboard-reset")!.click();
    await settle();
    slot("dashboard-reset-confirm")!.click();
    await settle();
    item("reviews").querySelector<HTMLElement>('[data-slot="dashboard-remove"]')!.click();
    await settle();
    slot("dashboard-save")!.click();
    await settle();
    expect(arrangementDelete.calls).toBe(0);
    expect((arrangementPut.bodies[0]!.modules as Array<{ key: string }>).map((m) => m.key)).not.toContain("reviews");
  });

  it("never replaces an open draft when the saved preferences are refetched", async () => {
    await openDashboard(locale);
    await customize();
    await moveVia("reviews", "start");
    preferences = { ...SAVED, modules: [SAVED.modules[0]!], arrangementUpdatedAt: "2026-10-31T09:00:00.000Z" };
    await useNuxtApp().$queryClient.refetchQueries({ queryKey: ["admin", "dashboard-preferences"] });
    await settle();
    expect(order()).toEqual(["needs-attention", "reviews", "sales-summary", "sales-trend"]);
  });

  it("has no axe violations in Customize mode", async () => {
    await openDashboard(locale);
    await customize();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe.each(["en", "fa"] as const)("Dashboard · Chart style (%s)", (locale) => {
  const i18nT = (key: string) => i18n().t(`admin.dashboard.chartStyle.${key}`);

  it("lists Soft, Glow and Pro with a thumbnail each and the current one ticked", async () => {
    await openDashboard(locale);
    await press(slot("chart-style-trigger")!);
    const options = [...document.querySelectorAll<HTMLElement>("[data-chart-style-option]")];
    expect(options.map((o) => o.dataset.chartStyleOption)).toEqual(["soft", "glow", "pro"]);
    expect(options.map((o) => o.textContent!.trim())).toEqual([i18nT("soft"), i18nT("glow"), i18nT("pro")]);
    for (const option of options) expect(option.querySelector('[data-slot="chart-style-thumbnail"]')).not.toBeNull();
    expect(options[0]!.getAttribute("aria-checked")).toBe("true");
    expect(options[1]!.getAttribute("aria-checked")).toBe("false");
  });

  it("saves the choice at once, outside Customize, and every chart follows immediately", async () => {
    await openDashboard(locale);
    expect(slot("dashboard-grid")!.dataset.chartStyle).toBe("soft");
    await press(slot("chart-style-trigger")!);
    $('[data-chart-style-option="glow"]')!.click();
    await settle();
    expect(chartStyle.bodies).toEqual([{ chartStyle: "glow" }]);
    expect(slot("dashboard-grid")!.dataset.chartStyle).toBe("glow");
    await press(slot("chart-style-trigger")!);
    expect($('[data-chart-style-option="glow"]')!.getAttribute("aria-checked")).toBe("true");
  });

  it("rolls back when the save fails", async () => {
    chartStyle.status = "fail";
    await openDashboard(locale);
    await press(slot("chart-style-trigger")!);
    $('[data-chart-style-option="glow"]')!.click();
    await settle();
    expect(chartStyle.bodies).toEqual([{ chartStyle: "glow" }]);
    expect(slot("dashboard-grid")!.dataset.chartStyle).toBe("soft");
  });

  it("changes during an open draft without touching it", async () => {
    await openDashboard(locale);
    await customize();
    await moveVia("reviews", "start");
    await press(slot("chart-style-trigger")!);
    $('[data-chart-style-option="glow"]')!.click();
    await settle();
    expect(order()).toEqual(["needs-attention", "reviews", "sales-summary", "sales-trend"]);
    expect(slot("dashboard-edit-bar")).not.toBeNull();
    expect(slot("dashboard-grid")!.dataset.chartStyle).toBe("glow");
  });
});

describe("Dashboard · a role with no modules", () => {
  it("hides Customize and Chart style", async () => {
    preferences = { ...SAVED, modules: [], pickerModules: [], ranges: {} };
    await openDashboard("en");
    expect(slot("dashboard-no-modules")).not.toBeNull();
    expect(slot("dashboard-customize")).toBeNull();
    expect(slot("chart-style-trigger")).toBeNull();
  });
});

describe.each(["en", "fa"] as const)("Dashboard · Choose modules (%s)", (locale) => {
  const choose = (name: string) => i18n().t(`admin.dashboard.customize.choose.${name}`);
  const open = async () => {
    await openDashboard(locale);
    await customize();
    slot("dashboard-choose-modules")!.click();
    await settle();
  };
  const card = (key: string) => $(`[data-slot="dashboard-choose-card"][data-module="${key}"]`)!;
  const box = (key: string) => card(key).querySelector<HTMLElement>('[data-slot="dashboard-choose-checkbox"]')!;
  const digits = (text: string) => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : text);
  const count = () => slot("dashboard-choose-count")!.textContent;
  const title = (key: string) => i18n().t(`admin.dashboard.modules.${key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`);

  it("shows one 'Sample' card per module the role may use, ticked for those in the draft, with Needs attention locked", async () => {
    await open();
    const keys = [...document.querySelectorAll<HTMLElement>('[data-slot="dashboard-choose-card"]')].map((c) => c.dataset.module);
    expect(keys).toEqual(["needs-attention", "sales-summary", "sales-trend", "reviews"]);
    for (const key of keys) {
      expect(card(key!).querySelector('[data-slot="dashboard-choose-sample"]')!.textContent).toBe(choose("sample"));
      expect(box(key!).getAttribute("aria-checked")).toBe("true");
      expect(card(key!).querySelector("a")).toBeNull(); // a sample is never a link
      expect(card(key!).querySelector('[data-slot="module-sample"]')!.getAttribute("aria-hidden")).toBe("true");
    }
    expect(box("needs-attention").hasAttribute("disabled")).toBe(true);
    expect(card("needs-attention").querySelector('[data-slot="dashboard-choose-locked"]')!.textContent).toBe(choose("alwaysShown"));
    expect(box("sales-trend").hasAttribute("disabled")).toBe(false);
    expect(count()).toBe(i18n().t("admin.dashboard.customize.choose.count", { n: digits("4"), total: digits("4") }));
  });

  it("unticking removes the module from the draft and ticking adds it back at the end with its default width and Fill off", async () => {
    await open();
    box("sales-trend").click();
    await settle();
    expect(box("sales-trend").getAttribute("aria-checked")).toBe("false");
    expect(count()).toContain(digits("3"));
    expect(order()).toEqual(["needs-attention", "sales-summary", "reviews"]);
    box("sales-trend").click();
    await settle();
    expect(box("sales-trend").getAttribute("aria-checked")).toBe("true");
    expect(order()).toEqual(["needs-attention", "sales-summary", "reviews", "sales-trend"]);
    expect(count()).toContain(digits("4"));
    expect($('[data-slot="dashboard-announcement"]')!.textContent).toContain(i18n().t("admin.dashboard.customize.added", { module: title("sales-trend") }));
    slot("dashboard-choose-done")!.click();
    await settle();
    slot("dashboard-save")!.click();
    await settle();
    expect(arrangementPut.bodies).toEqual([
      {
        modules: [
          { key: "needs-attention", width: "full", fill: false },
          { key: "sales-summary", width: "third", fill: false },
          { key: "reviews", width: "half", fill: false },
          { key: "sales-trend", width: "full", fill: false },
        ],
        expectedUpdatedAt: "2026-10-30T10:00:00.000Z",
      },
    ]);
  });

  it("changes nothing on the server until Save; Cancel discards the additions and removals", async () => {
    await open();
    box("reviews").click();
    await settle();
    slot("dashboard-choose-done")!.click();
    await settle();
    expect(order()).not.toContain("reviews");
    slot("dashboard-cancel")!.click();
    await settle();
    expect(arrangementPut.bodies).toEqual([]);
    expect(order()).toEqual(["needs-attention", "sales-summary", "sales-trend", "reviews"]);
  });

  it("draws the sample in the admin's Chart style", async () => {
    preferences = { ...SAVED, chartStyle: "pro" };
    await open();
    expect(card("sales-trend").querySelector('[data-slot="module-sample"]')!.getAttribute("data-chart-style")).toBe("pro");
    expect(card("sales-trend").querySelector('[data-slot="chart-style-thumbnail"]')!.getAttribute("data-style")).toBe("pro");
  });

  it("has no axe violations", async () => {
    await open();
    // The page behind a modal dialog is hidden from assistive technology by the dialog itself; the dialog is what is checked.
    expect(await axeViolations($('[data-slot="dashboard-choose-dialog"]')!)).toEqual([]);
  });
});
