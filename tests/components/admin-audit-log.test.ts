import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AuditLogPage from "~/pages/admin/audit-log.vue";
import type { AdminAuditListItem } from "~~/shared/schemas/admin-audit-log";
import { axeViolations } from "./support/axe";

const { state } = vi.hoisted(() => ({ state: { items: [] as unknown[], failLoad: false } }));
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-audit-log"] } }));
registerEndpoint("/api/v1/admin/audit-log", {
  method: "GET",
  handler: () => {
    if (state.failLoad) throw createError({ statusCode: 500 });
    return { items: state.items };
  },
});

const event = (over: Partial<AdminAuditListItem> = {}): AdminAuditListItem => ({
  id: crypto.randomUUID(),
  createdAt: "2026-10-24T08:00:00.000Z",
  action: "product.update",
  outcome: "success",
  reason: null,
  actor: { id: "a1", givenName: "Sara", familyName: "Ahmadi", phoneE164: "+989121234567" },
  entityType: "perfume",
  entityId: null,
  changeCount: 3,
  ...over,
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(route = "/en/admin/audit-log") {
  const wrapper = await mountSuspended(AuditLogPage, { attachTo: document.body, route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const cards = () => [...document.querySelectorAll<HTMLElement>('[data-slot="audit-event"]')];
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  state.items = [];
  state.failLoad = false;
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("Audit log page", () => {
  it("shows the empty state when there are no events", async () => {
    await mount();
    expect(text(document.querySelector('[data-slot="audit-empty"]'))).toBe("No audit events yet.");
  });

  it("shows five skeleton cards while loading", async () => {
    const wrapper = await mountSuspended(AuditLogPage, { attachTo: document.body, route: "/en/admin/audit-log" });
    mounted.push(wrapper);
    expect(document.querySelectorAll('[data-slot="audit-skeleton"] > li')).toHaveLength(5);
  });

  it("shows an alert with Retry on failure and recovers on Retry", async () => {
    state.failLoad = true;
    await mount();
    const alert = document.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("The audit log could not be loaded.");
    state.failLoad = false;
    state.items = [event()];
    [...alert.querySelectorAll("button")].find((b) => b.textContent?.includes("Try again"))!.click();
    await settle();
    expect(cards()).toHaveLength(1);
  });

  it("groups events under Tehran day headings, newest day first", async () => {
    // 23:50 Tehran on 24 Oct and 00:10 Tehran on 25 Oct share a UTC date.
    state.items = [event({ id: "late", createdAt: "2026-10-24T20:40:00.000Z" }), event({ id: "early", createdAt: "2026-10-24T20:20:00.000Z" })];
    await mount();
    const days = [...document.querySelectorAll('[data-slot="audit-day"]')];
    expect(days.map((day) => text(day.querySelector("h2")))).toEqual(["25 Oct 2026", "24 Oct 2026"]);
    expect(days.map((day) => text(day.querySelector('[data-slot="time"]')))).toEqual(["00:10", "23:50"]);
  });

  it("shows the label, actor, change count, time and quoted reason on a card", async () => {
    state.items = [event({ reason: "Fixed a typo" })];
    await mount();
    const card = cards()[0]!;
    expect(text(card.querySelector("bdi"))).toBe("Product updated");
    expect(text(card.querySelector('[data-slot="actor"]'))).toBe("Sara Ahmadi");
    expect(text(card.querySelector('[data-slot="change-count"]'))).toBe("3 changes");
    expect(text(card.querySelector('[data-slot="time"]'))).toBe("11:30");
    expect(text(card.querySelector('[data-slot="reason"]'))).toBe("“Fixed a typo”");
    expect(card.querySelector('[data-slot="outcome-badge"]')).toBeNull();
  });

  it("reads 1 change and No recorded changes", async () => {
    state.items = [event({ changeCount: 1 }), event({ changeCount: 0 })];
    await mount();
    expect(cards().map((card) => text(card.querySelector('[data-slot="change-count"]')))).toEqual(["1 change", "No recorded changes"]);
  });

  it("names an actor without a name by phone (left-to-right) and an event without an actor as System", async () => {
    state.items = [event({ actor: { id: "a2", givenName: null, familyName: null, phoneE164: "+989121234567" } }), event({ actor: null })];
    await mount();
    const [phone, system] = cards().map((card) => card.querySelector('[data-slot="actor"]')!);
    expect(text(phone)).toBe("09121234567");
    expect(phone!.getAttribute("dir")).toBe("ltr");
    expect(text(system)).toBe("System");
  });

  it("marks denied and failed rows with a red dot and a badge, and shows an unknown key raw in monospace", async () => {
    state.items = [event({ outcome: "denied" }), event({ outcome: "failed" }), event({ action: "faq.reorder" })];
    await mount();
    const [denied, failed, unknown] = cards();
    expect(text(denied!.querySelector('[data-slot="outcome-badge"]'))).toBe("Denied");
    expect(text(failed!.querySelector('[data-slot="outcome-badge"]'))).toBe("Failed");
    expect(denied!.querySelector('[data-slot="audit-dot"]')!.className).toContain("bg-destructive");
    expect(unknown!.querySelector('[data-slot="audit-dot"]')!.className).not.toContain("bg-destructive");
    expect(text(unknown!.querySelector('[data-slot="raw-action"]'))).toBe("faq.reorder");
    expect(unknown!.querySelector('[data-slot="raw-action"]')!.className).toContain("font-mono");
  });

  it("renders as plain text isolated with bdi", async () => {
    state.items = [event({ reason: "<b>bold</b>", actor: { id: "a1", givenName: "<i>X</i>", familyName: null, phoneE164: "+989121234567" } })];
    await mount();
    const card = cards()[0]!;
    expect(card.querySelector("b, i")).toBeNull();
    expect(card.querySelector('[data-slot="reason"] bdi')?.textContent).toContain("<b>bold</b>");
    expect(card.querySelector('[data-slot="actor"]')?.tagName).toBe("BDI");
  });

  it("shows Persian copy, digits and a Jalali day heading in fa", async () => {
    state.items = [event({ reason: "اصلاح", outcome: "denied" })];
    await mount("/admin/audit-log");
    const card = cards()[0]!;
    expect(text(card.querySelector("bdi"))).toBe("محصول ویرایش شد");
    expect(text(card.querySelector('[data-slot="change-count"]'))).toBe("۳ تغییر");
    expect(text(card.querySelector('[data-slot="time"]'))).toBe("۱۱:۳۰");
    expect(text(card.querySelector('[data-slot="outcome-badge"]'))).toBe("رد شده");
    expect(text(card.querySelector('[data-slot="reason"]'))).toBe("«اصلاح»");
    expect(text(document.querySelector("h2"))).toBe("۲ آبان ۱۴۰۵");
  });

  it("has no axe violations with events", async () => {
    state.items = [event({ reason: "Fixed" }), event({ outcome: "denied", action: "faq.reorder", actor: null })];
    await mount();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
