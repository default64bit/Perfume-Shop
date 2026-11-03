import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createError, getQuery } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AuditLogPage from "~/pages/admin/audit-log.vue";
import type { AdminAuditListItem } from "~~/shared/schemas/admin-audit-log";
import { axeViolations } from "./support/axe";

const { state } = vi.hoisted(() => ({
  state: { items: [] as unknown[], targets: { user: {}, role: {}, order: {}, perfume: {} } as Record<string, Record<string, unknown>>, failLoad: false, nextCursor: null as string | null, previousCursor: null as string | null, cursors: [] as (string | undefined)[], queries: [] as Record<string, unknown>[], actors: [] as unknown[], extraPermissions: [] as string[], detail: null as unknown, detailFails: false, detailRequests: 0 },
}));
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-audit-log", ...state.extraPermissions] } }));
registerEndpoint("/api/v1/admin/audit-log", {
  method: "GET",
  handler: (event) => {
    if (state.failLoad) throw createError({ statusCode: 500 });
    state.cursors.push(getQuery(event).cursor as string | undefined);
    state.queries.push({ ...getQuery(event) });
    return { items: state.items, targets: state.targets, nextCursor: state.nextCursor, previousCursor: state.previousCursor };
  },
});
registerEndpoint("/api/v1/admin/audit-log/actors", { method: "GET", handler: () => ({ items: state.actors }) });
registerEndpoint("/api/v1/admin/audit-log/event-1", {
  method: "GET",
  handler: () => {
    state.detailRequests++;
    if (state.detailFails) throw createError({ statusCode: 500 });
    return state.detail;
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
  facts: null,
  target: null,
  link: null,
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
  state.targets = { user: {}, role: {}, order: {}, perfume: {} };
  state.failLoad = false;
  state.nextCursor = null;
  state.previousCursor = null;
  state.cursors = [];
  state.queries = [];
  state.actors = [];
  state.detail = null;
  state.extraPermissions = [];
  state.detailFails = false;
  state.detailRequests = 0;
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
    expect(days.map((day) => text(day.querySelector("h3")))).toEqual(["25 Oct 2026", "24 Oct 2026"]);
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
    state.items = [event({ outcome: "denied" }), event({ outcome: "failed" }), event({ action: "policy_page.update" })];
    await mount();
    const [denied, failed, unknown] = cards();
    expect(text(denied!.querySelector('[data-slot="outcome-badge"]'))).toBe("Denied");
    expect(text(failed!.querySelector('[data-slot="outcome-badge"]'))).toBe("Failed");
    expect(denied!.querySelector('[data-slot="audit-dot"]')!.className).toContain("bg-destructive");
    expect(unknown!.querySelector('[data-slot="audit-dot"]')!.className).not.toContain("bg-destructive");
    expect(text(unknown!.querySelector('[data-slot="raw-action"]'))).toBe("policy_page.update");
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
    expect(text(document.querySelector("h3"))).toBe("۲ آبان ۱۴۰۵");
  });

  it("has no axe violations with events", async () => {
    state.items = [event({ reason: "Fixed" }), event({ outcome: "denied", action: "policy_page.update", actor: null })];
    await mount();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("Audit log paging", () => {
  const press = async (slot: string) => {
    (document.querySelector(`[data-slot="${slot}"]`) as HTMLButtonElement).click();
    await settle();
  };
  const button = (slot: string) => document.querySelector(`[data-slot="${slot}"]`) as HTMLButtonElement;

  it("disables Previous on the newest page and Next on the last", async () => {
    state.items = [event()];
    await mount();
    expect(button("audit-previous").disabled).toBe(true);
    expect(button("audit-next").disabled).toBe(true);
  });

  it("follows the cursors the server sends, with Next requesting the cursor and Previous enabled after it", async () => {
    state.items = [event()];
    state.nextCursor = "next-token";
    await mount();
    expect(button("audit-next").disabled).toBe(false);
    state.nextCursor = null;
    state.previousCursor = "prev-token";
    await press("audit-next");
    expect(state.cursors).toEqual([undefined, "next-token"]);
    expect(useRoute().query.cursor).toBe("next-token");
    expect(button("audit-previous").disabled).toBe(false);
    expect(button("audit-next").disabled).toBe(true);
  });

  it("drops a cursor from the URL when the page it leads to is the newest", async () => {
    state.items = [event()];
    await mount("/en/admin/audit-log?cursor=garbage");
    await settle();
    expect(useRoute().query.cursor).toBeUndefined();
  });

  it("moves focus to the feed heading after changing page", async () => {
    state.items = [event()];
    state.nextCursor = "next-token";
    await mount();
    state.nextCursor = null;
    state.previousCursor = "prev-token";
    await press("audit-next");
    await settle();
    expect(document.activeElement).toBe(document.querySelector('[data-slot="audit-feed-heading"]'));
  });
});

describe("Audit log Details panel", () => {
  const detail = (over: Record<string, unknown> = {}) => ({ id: "event-1", createdAt: "2026-10-24T08:00:00.000Z", action: "product.update", outcome: "success", reason: "kept out", actor: null, entityType: "perfume", entityId: "p-1", correlationId: "req-9", summary: { name: { from: "A", to: "B" } }, ...over });
  const card = () => document.querySelector<HTMLElement>('[data-slot="audit-event"]')!;
  const toggle = () => card().querySelector<HTMLButtonElement>('[data-slot="details-toggle"]')!;
  const panel = () => card().querySelector<HTMLElement>('[data-slot="details-panel"]')!;
  const click = async (el: Element) => {
    (el as HTMLElement).click();
    await settle();
  };

  beforeEach(() => {
    state.items = [event({ id: "event-1" })];
    state.detail = detail();
  });

  it("opens on a click anywhere on the card with one request, keeps text clicks inside, and closes from the card again", async () => {
    await mount();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(panel().hasAttribute("inert")).toBe(true);
    await click(card().querySelector("article")!);
    expect(state.detailRequests).toBe(1);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(panel().hasAttribute("inert")).toBe(false);
    expect(toggle().getAttribute("aria-controls")).toBe(panel().id);
    await click(card().querySelector('[data-slot="details-rows"] li')!);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    await click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    await click(toggle());
    expect(state.detailRequests).toBe(1);
  });

  it("shows the change rows, raw key, group, entity and request ID, and never repeats the reason", async () => {
    await mount();
    await click(toggle());
    const body = panel();
    expect(text(body.querySelector('[data-slot="details-rows"]'))).toBe("Name: A → B");
    expect(text(body.querySelector('[data-slot="detail-key"]'))).toBe("product.update");
    expect(text(body.querySelector('[data-slot="detail-group"]'))).toBe("Catalog");
    expect(text(body.querySelector('[data-slot="detail-entity"]'))).toBe("perfume/p-1");
    expect(text(body.querySelector('[data-slot="detail-request"]'))).toBe("req-9");
    expect(body.textContent).not.toContain("kept out");
  });

  it("shows Other for an unknown key, a dash for a null entity id and No request ID when absent", async () => {
    state.detail = detail({ action: "policy_page.update", entityId: null, correlationId: null, summary: null });
    await mount();
    await click(toggle());
    expect(text(panel().querySelector('[data-slot="detail-group"]'))).toBe("Other");
    expect(text(panel().querySelector('[data-slot="detail-entity"]'))).toBe("perfume/—");
    expect(text(panel().querySelector('[data-slot="detail-request"]'))).toBe("No request ID");
    expect(text(panel().querySelector('[data-slot="details-none"]'))).toBe("No recorded changes.");
  });

  it("shows five of 14 price rows, reveals the rest in place without a request, and resets on close", async () => {
    const prices = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`p${i}`, { from: i, to: i + 1 }]));
    state.detail = detail({ action: "bottle-size.prices", summary: { prices } });
    await mount();
    await click(toggle());
    expect(panel().querySelectorAll('[data-slot="details-rows"] li')).toHaveLength(5);
    expect(text(panel().querySelector('[data-slot="show-all"]'))).toBe("Show all 14 changes");
    await click(panel().querySelector('[data-slot="show-all"]')!);
    expect(panel().querySelectorAll('[data-slot="details-rows"] li')).toHaveLength(14);
    expect(state.detailRequests).toBe(1);
    await click(toggle());
    await click(toggle());
    expect(panel().querySelectorAll('[data-slot="details-rows"] li')).toHaveLength(5);
  });

  it("shows an error with Retry inside the panel, and the page keeps working", async () => {
    state.detailFails = true;
    await mount();
    await click(toggle());
    expect(panel().querySelector('[role="alert"]')?.textContent).toContain("The details could not be loaded.");
    state.detailFails = false;
    await click([...panel().querySelectorAll("button")].find((b) => b.textContent?.includes("Try again"))!);
    expect(text(panel().querySelector('[data-slot="details-rows"]'))).toBe("Name: A → B");
    expect(document.querySelectorAll('[data-slot="audit-event"]')).toHaveLength(1);
  });

  it("formats amounts, booleans and nulls with the locale's digits", async () => {
    state.detail = detail({ summary: { amountToman: { from: null, to: 50000 }, ok: true } });
    await mount("/admin/audit-log");
    await click(toggle());
    expect([...panel().querySelectorAll('[data-slot="details-rows"] li')].map((li) => text(li))).toEqual(["مبلغ: — ← ۵۰٬۰۰۰ تومان", "Ok: بله"]);
  });

  it("animates over 300 ms and is instant under reduced motion", async () => {
    await mount();
    expect(panel().className).toContain("duration-300");
    expect(panel().className).toContain("motion-reduce:transition-none");
    expect(card().querySelector("svg")!.getAttribute("class")).toContain("rtl:-scale-x-100");
  });
});

describe("Audit log sentences", () => {
  const first = () => text(document.querySelector('[data-slot="sentence"]'))?.replace(/[\u2068\u2069]/g, "");
  const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

  it("reads a delivery fee change as a sentence with Toman amounts, in en and fa", async () => {
    state.items = [event({ action: "shop_settings.update_delivery", facts: { old: { deliveryFeeToman: 50000 }, new: { deliveryFeeToman: 60000 } } })];
    await mount();
    expect(first()).toBe("Sara Ahmadi changed the delivery fee from 50,000 Toman to 60,000 Toman");
    expect(document.querySelector('[data-slot="change-count"]')).toBeNull();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    useNuxtApp().$queryClient.clear();
    await mount("/admin/audit-log");
    expect(first()).toBe("Sara Ahmadi هزینه ارسال را از ۵۰٬۰۰۰ تومان به ۶۰٬۰۰۰ تومان تغییر داد");
  });

  it("names the target by name, not phone, and falls back to the plain noun when it cannot be found", async () => {
    state.targets = { user: { [ID]: "Maryam Hosseini" }, role: {}, order: {}, perfume: {} };
    state.items = [
      event({ action: "wallet.adjust", facts: { amountToman: -150000 }, target: { type: "user", id: ID }, reason: "Duplicate credit" }),
      event({ action: "user.disable", facts: {}, target: { type: "user", id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c" } }),
      event({ action: "role.update", facts: { addedCount: 1, removedCount: 0 }, target: { type: "role", id: ID } }),
      event({ action: "order.ship", facts: { trackingCode: "RX1" }, target: null }),
    ];
    await mount();
    const sentences = [...document.querySelectorAll('[data-slot="sentence"]')].map((el) => text(el)?.replace(/[\u2068\u2069]/g, ""));
    expect(sentences).toEqual([
      "Sara Ahmadi debited 150,000 Toman from the wallet of Maryam Hosseini",
      "Sara Ahmadi disabled the account of a user",
      "Sara Ahmadi edited a role: 1 permission added, 0 removed",
      "Sara Ahmadi marked an order as shipped, tracking code RX1",
    ]);
    expect(document.body.textContent).not.toContain("09121234567");
    expect(text(document.querySelector('[data-slot="reason"]'))).toBe("“Duplicate credit”");
  });

  it("names an order by number with locale digits and a role by name", async () => {
    state.targets = { user: {}, role: { [ID]: "Support agent" }, order: { [ID]: 10492 }, perfume: {} };
    state.items = [event({ action: "refund.wallet", facts: { amountToman: 9000 }, target: { type: "order", id: ID } }), event({ action: "role.update", facts: { addedCount: 3, removedCount: 2 }, target: { type: "role", id: ID } })];
    await mount("/admin/audit-log");
    const sentences = [...document.querySelectorAll('[data-slot="sentence"]')].map((el) => text(el)?.replace(/[\u2068\u2069]/g, ""));
    expect(sentences[0]).toContain("سفارش ۱۰۴۹۲");
    expect(sentences[1]).toContain("نقش Support agent");
  });

  it("keeps the fallback for an action without a sentence and for a sentence action whose facts cannot make one", async () => {
    state.items = [event(), event({ action: "wallet.adjust", facts: {} })];
    await mount();
    expect(document.querySelectorAll('[data-slot="sentence"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-slot="change-count"]')).toHaveLength(2);
  });
});

describe("Audit log filters", () => {
  const SARA = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  const lastQuery = () => state.queries.at(-1);
  const type = async (value: string) => {
    const input = document.querySelector<HTMLInputElement>('[data-slot="audit-filters"] input[type="search"]')!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    await settle();
  };

  it("sends the filters from the URL to the list and reproduces them on reload", async () => {
    state.items = [event()];
    await mount(`/en/admin/audit-log?group=sales&actor=${SARA}&from=2026-10-25&to=2026-10-26&q=req_1`);
    expect(lastQuery()).toEqual({ group: "sales", actor: SARA, from: "2026-10-25", to: "2026-10-26", q: "req_1" });
    expect((document.querySelector('[data-slot="audit-filters"] input[type="search"]') as HTMLInputElement).value).toBe("req_1");
    expect(document.querySelector('[data-slot="audit-clear"]')).not.toBeNull();
  });

  it("debounces the search and writes it to the URL with the cursor dropped", async () => {
    state.items = [event()];
    await mount("/en/admin/audit-log?cursor=abc");
    await type("req_51d7b0aa");
    expect(useRoute().query).toEqual({ q: "req_51d7b0aa" });
    expect(lastQuery()).toEqual({ q: "req_51d7b0aa" });
  });

  it("offers every admin with an event plus System in the Actor select", async () => {
    state.actors = [{ id: SARA, givenName: "Sara", familyName: "Ahmadi", phoneE164: "+989121234567" }];
    state.items = [event()];
    await mount();
    expect(document.querySelectorAll('[data-slot="audit-filters"] button[role="combobox"]')).toHaveLength(2);
  });

  it("drops invalid URL values, shows the unfiltered newest events and cleans the address", async () => {
    state.items = [event()];
    await mount("/en/admin/audit-log?group=bogus&from=2026-13-40&actor=nobody&entityType=order");
    await settle();
    expect(useRoute().query).toEqual({});
    expect(lastQuery()).toEqual({});
    expect(cards()).toHaveLength(1);
  });

  it("shows the filtered-empty state with Clear filters, which clears everything including the cursor", async () => {
    state.items = [];
    await mount("/en/admin/audit-log?group=sales&from=2026-10-26&to=2026-10-25");
    expect(text(document.querySelector('[data-slot="audit-empty"]'))).toContain("No events match these filters.");
    state.items = [event()];
    const clear = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="audit-empty"] button')].find((b) => b.textContent?.includes("Clear filters"))!;
    clear.click();
    await settle();
    expect(useRoute().query).toEqual({});
    expect(cards()).toHaveLength(1);
    expect(document.querySelector('[data-slot="audit-clear"]')).toBeNull();
  });

  it("shows the plain empty text, with no Clear button, when no filter is active", async () => {
    await mount();
    expect(text(document.querySelector('[data-slot="audit-empty"]'))).toBe("No audit events yet.");
  });

  it("mirrors the toolbar in Persian", async () => {
    state.items = [event()];
    await mount("/admin/audit-log?group=sales");
    expect(document.querySelector('[data-slot="audit-filters"] input')?.getAttribute("aria-label")).toBe("جست‌وجو با شناسه موجودیت یا شناسه درخواست");
    expect(text(document.querySelector('[data-slot="audit-clear"]'))).toBe("پاک کردن فیلترها");
  });
});

describe("Audit log Open links and entity chip", () => {
  const ORDER = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  const openLink = () => document.querySelector<HTMLAnchorElement>('[data-slot="open-link"]');
  const openFirst = async () => {
    document.querySelector<HTMLButtonElement>('[data-slot="details-toggle"]')!.click();
    await settle();
  };
  beforeEach(() => {
    state.detail = { id: "event-1", createdAt: "2026-10-24T08:00:00.000Z", action: "order.ship", outcome: "success", reason: null, actor: null, entityType: "order", entityId: ORDER, correlationId: null, summary: {} };
    state.items = [event({ id: "event-1", action: "order.ship", link: { kind: "order", path: `/admin/orders/${ORDER}`, permission: "view-orders" } })];
  });

  it("shows an Open link to the record's page when the viewer holds its permission, with the locale prefix in English", async () => {
    state.extraPermissions = ["view-orders"];
    await mount("/en/admin/audit-log");
    await openFirst();
    expect(openLink()?.getAttribute("href")).toBe(`/en/admin/orders/${ORDER}`);
    expect(text(openLink())).toBe("Open order");
  });

  it("uses an unprefixed link in Persian", async () => {
    state.extraPermissions = ["view-orders"];
    await mount("/admin/audit-log");
    await openFirst();
    expect(openLink()?.getAttribute("href")).toBe(`/admin/orders/${ORDER}`);
    expect(text(openLink())).toBe("باز کردن سفارش");
  });

  it("shows no link to an admin who holds view-audit-log but not the page's permission, or when the event has none", async () => {
    await mount();
    await openFirst();
    expect(openLink()).toBeNull();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    useNuxtApp().$queryClient.clear();
    state.extraPermissions = ["view-orders"];
    state.items = [event({ id: "event-1", action: "order.ship", link: null })];
    await mount();
    await openFirst();
    expect(openLink()).toBeNull();
  });

  it("shows the chip for a named record, restricts the feed to it and drops both parameters when removed", async () => {
    state.targets = { user: {}, role: {}, order: { [ORDER]: 10492 }, perfume: {} };
    await mount(`/en/admin/audit-log?entityType=order&entityId=${ORDER}`);
    expect(lastQueryOf()).toEqual({ entityType: "order", entityId: ORDER });
    expect(text(document.querySelector('[data-slot="audit-chip"]'))).toBe("History of order 10492");
    expect(document.querySelector('[data-slot="audit-clear"]')).not.toBeNull();
    (document.querySelector('[data-slot="audit-chip-remove"]') as HTMLButtonElement).click();
    await settle();
    expect(useRoute().query).toEqual({});
    expect(document.querySelector('[data-slot="audit-chip"]')).toBeNull();
  });

  it("names the chip in Persian digits, and shows type/id in monospace for a record that cannot be named", async () => {
    state.targets = { user: {}, role: {}, order: { [ORDER]: 10492 }, perfume: {} };
    await mount(`/admin/audit-log?entityType=order&entityId=${ORDER}`);
    expect(text(document.querySelector('[data-slot="audit-chip"]'))).toBe("تاریخچه سفارش ۱۰۴۹۲");
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    useNuxtApp().$queryClient.clear();
    state.targets = { user: {}, role: {}, order: {}, perfume: {} };
    await mount(`/en/admin/audit-log?entityType=brand&entityId=${ORDER}`);
    expect(text(document.querySelector('[data-slot="audit-chip"]'))).toBe(`History of brand/${ORDER}`);
    expect(document.querySelector('[data-slot="audit-chip"] code')?.className).toContain("font-mono");
  });

  it("ignores either parameter alone and drops invalid values", async () => {
    await mount(`/en/admin/audit-log?entityType=order`);
    await settle();
    expect(useRoute().query).toEqual({});
    expect(document.querySelector('[data-slot="audit-chip"]')).toBeNull();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    useNuxtApp().$queryClient.clear();
    await mount(`/en/admin/audit-log?entityType=Bad%20Type&entityId=${ORDER}`);
    await settle();
    expect(useRoute().query).toEqual({});
  });
});
const lastQueryOf = () => state.queries.at(-1);
