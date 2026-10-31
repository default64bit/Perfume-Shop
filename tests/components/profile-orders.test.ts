import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, getQuery } from "h3";
import App from "~/app.vue";
import { ORDER_STATES } from "~~/shared/constants/database-enums";
import type { OrderCountsResponse, OrderDetail, OrderListItem, OrderListResponse } from "~~/shared/schemas/profile-orders";
import { axeViolations } from "./support/axe";

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }));
// Routing stays real (links and closing the dialog navigate); only a hand-off to the bank is recorded and not followed.
mockNuxtImport("navigateTo", (original) => {
  return (...args: Parameters<typeof original>) => {
    navigateToMock(...args);
    return args[1]?.external ? Promise.resolve() : original(...args);
  };
});

// The Orders list and the order dialog (profile spec "Orders list", "Order dialog"; matrix O1 to O5), against
// a scripted server.
const ID = "0190a000-0000-7000-8000-0000000000dd";
const MISSING = "0190a000-0000-7000-8000-0000000000ee";
let all: OrderListItem[];
let listFails: "no" | "first" | "later";
let detail: OrderDetail;
let detailFails: boolean;
let listCalls: Array<{ state?: string; cursor?: string }>;
let detailReads: number;
let cancelResult: { status: number; code?: string };
let cancels: number;
let continueResult: { status: number; code?: string; redirectUrl?: string };
let siteInfo: Record<string, unknown>;

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: "Rad", isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => siteInfo);
registerEndpoint("/api/v1/me/orders", (event) => {
  const query = getQuery(event) as { state?: string; cursor?: string };
  listCalls.push(query);
  if (listFails === "first" || (listFails === "later" && query.cursor)) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
  const matching = all.filter((order) => !query.state || order.state === query.state);
  const start = query.cursor ? Number(Buffer.from(query.cursor, "base64url").toString()) : 0;
  const page = matching.slice(start, start + 10);
  return { items: page, nextCursor: start + 10 < matching.length ? Buffer.from(String(start + 10)).toString("base64url") : null } satisfies OrderListResponse;
});
registerEndpoint("/api/v1/me/orders/counts", () => {
  const byState = Object.fromEntries(ORDER_STATES.map((state) => [state, all.filter((order) => order.state === state).length]));
  return { total: all.length, byState } as OrderCountsResponse;
});
registerEndpoint(`/api/v1/me/orders/${ID}`, () => {
  detailReads += 1;
  if (detailFails) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
  return detail;
});
registerEndpoint(`/api/v1/me/orders/${MISSING}`, () => {
  throw createError({ statusCode: 404, statusMessage: "x", data: { code: "order_not_found" } });
});
registerEndpoint(`/api/v1/me/orders/${ID}/cancel`, {
  method: "POST",
  handler: () => {
    cancels += 1;
    if (cancelResult.status !== 200) throw createError({ statusCode: cancelResult.status, statusMessage: "x", data: { code: cancelResult.code } });
    return { status: "cancelled" };
  },
});
registerEndpoint(`/api/v1/me/orders/${ID}/payment/redirect`, {
  method: "POST",
  handler: () => {
    if (continueResult.status !== 200) throw createError({ statusCode: continueResult.status, statusMessage: "x", data: { code: continueResult.code } });
    return { redirectUrl: continueResult.redirectUrl };
  },
});

const line = (n: number) => ({ perfumeNameFa: `عطر ${n}`, perfumeNameEn: `Perfume ${n}`, sizeMl: 50, quantity: 2, lineSubtotalToman: 100_000 * n, listSubtotalToman: 100_000 * n, promotionPercentage: null as number | null, imageUrl: `https://media.test/p${n}.webp` });
const card = (n: number, overrides: Partial<OrderListItem> = {}): OrderListItem => ({
  id: `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`,
  orderNumber: 100_000 + n,
  state: "paid",
  createdAt: new Date(Date.UTC(2026, 9, 25, 8, 0) - n * 3_600_000).toISOString(),
  paymentLabel: "paid",
  payableTotalToman: 250_000,
  payBy: null,
  items: [line(1)],
  moreItems: 0,
  ...overrides,
});
const orderDetail = (overrides: Partial<OrderDetail> = {}): OrderDetail => ({
  id: ID,
  orderNumber: 100_007,
  state: "pending_payment",
  createdAt: "2026-10-25T08:00:00.000Z",
  paymentLabel: "awaiting_payment",
  payBy: "2026-10-25T08:25:00.000Z",
  items: [line(1), { ...line(2), imageUrl: null }],
  purchaser: { givenName: "Sara", familyName: "Rad", phone: "+989121110000", telephone: null },
  delivery: { recipientGivenName: "Sara", recipientFamilyName: "Rad", recipientPhone: "+989121110001", province: "Tehran", city: "Tehran", postalCode: "1234567890", addressText: "Valiasr St", correctedAt: null },
  giftWrap: false,
  tracking: null,
  summary: { merchandiseToman: 600_000, listToman: 600_000, promotionsToman: 0, discount: null, giftWrapToman: null, deliveryToman: 50_000, deliveryFree: false, totalToman: 650_000 },
  transactions: [{ kind: "hold", amountToman: 200_000 }, { kind: "bank_pending", amountToman: 450_000, underReview: false }],
  dates: [{ key: "placed", at: "2026-10-25T08:00:00.000Z" }],
  cancellationRequest: null,
  flags: { canContinue: true, canCancel: true, canRequestCancellation: false, needsRefundDestination: false },
  ...overrides,
});

function stubMedia(desktop = true) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: desktop && query.includes("min-width: 1024px"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async (ms = 60) => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function open(path = "/profile/orders", locale: "fa" | "en" = "en", desktop = true) {
  stubMedia(desktop);
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(App, { route: `${locale === "en" ? "/en" : ""}${path}`, attachTo: document.body });
  mounted.push(wrapper);
  await settle(120);
  return wrapper;
}
const $ = (selector: string) => document.body.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string) => $(selector)?.textContent?.replace(/\s+/g, " ").trim();
/** A filter pill's label without its count chip. */
const pillLabel = (pill: HTMLElement) => [...pill.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join("").trim();
const chipOf = (pill: HTMLElement) => pill.querySelector("[data-slot='count-chip']")?.textContent?.trim() ?? null;
const dialog = () => $("[data-slot='responsive-dialog']");
const i18n = () => useNuxtApp().$i18n;
const path = () => useRouter().currentRoute.value.fullPath;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  all = [card(1), card(2)];
  listFails = "no";
  detail = orderDetail();
  detailFails = false;
  listCalls = [];
  detailReads = 0;
  cancelResult = { status: 200 };
  cancels = 0;
  continueResult = { status: 200, redirectUrl: "https://bank.test/pay/A2" };
  siteInfo = { hasFaqs: false, contact: { phone: "+982100000000" } };
  navigateToMock.mockReset();
});
afterEach(async () => {
  mounted.splice(0).forEach((w) => w.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  await useNuxtApp().$i18n.setLocale("fa");
});

describe("the orders list", () => {
  it("shows the heading, the helper and a card per order: badge, number, date, tiles, total, payment label, Pay by (O3)", async () => {
    all = [card(1, { state: "pending_payment", paymentLabel: "awaiting_payment", payBy: "2026-10-25T08:25:00.000Z", items: [line(1), line(2), line(3)], moreItems: 2, payableTotalToman: 940_000 }), card(2)];
    await open();
    expect(text("h1")).toBe("Orders");
    expect(text("[data-slot='profile-helper']")).toBe(i18n().t("profile.helper.orders"));
    const [first] = $$("[data-slot='order-card']");
    expect(first!.dataset.state).toBe("pending_payment");
    expect(first!.querySelector("[data-slot='order-status']")!.textContent!.trim()).toBe("Pending payment");
    expect(first!.querySelector("h2")!.textContent!.trim()).toBe("Order 100001");
    expect(first!.querySelector("[data-slot='order-date']")!.textContent).toMatch(/25 Oct 2026/);
    expect(first!.querySelectorAll("[data-slot='order-tile']")).toHaveLength(3);
    expect(first!.querySelector("[data-slot='order-more']")!.textContent!.trim()).toBe("+2 more items");
    expect(first!.querySelector("[data-slot='order-total']")!.textContent!.trim()).toBe("940,000 Toman");
    expect(first!.querySelector("[data-slot='order-payment']")!.textContent!.trim()).toBe("Awaiting payment");
    expect(first!.querySelector("[data-slot='order-pay-by']")!.textContent).toMatch(/^Pay by \d\d:\d\d$/);
    expect(first!.querySelector("[data-slot='order-tile']")!.textContent).toContain("Perfume 1");
    expect(first!.querySelector("[data-slot='order-tile']")!.textContent).toContain("50 ml · 2");
    // The line's subtotal carries the Toman unit like the total does.
    expect(first!.querySelector("[data-slot='order-tile']")!.textContent).toContain("100,000 Toman");
    expect($$("[data-slot='order-card']")[1]!.querySelector("[data-slot='order-pay-by']")).toBeNull();
    expect(first!.querySelector("[data-slot='promoted-price']")).toBeNull();
    // The whole card is one link to the dialog and there are no actions on it.
    expect(first!.querySelectorAll("a")).toHaveLength(1);
    expect(first!.querySelector("a")!.getAttribute("href")).toBe(`/en/profile/orders/${first!.dataset.orderId}`);
    expect(first!.querySelectorAll("button")).toHaveLength(0);
  });

  it("renders Persian digits, the Jalali date and the Toman unit in fa", async () => {
    await open("/profile/orders", "fa");
    expect(text("h1")).toBe("سفارش‌ها");
    expect(text("[data-slot='order-card'] h2")).toBe("سفارش ۱۰۰۰۰۱");
    expect(text("[data-slot='order-total']")).toBe("۲۵۰٬۰۰۰ تومان");
    expect($("[data-slot='order-date']")!.textContent).toMatch(/۱۴۰۵/);
  });

  it("has the All pill and the eight states as links, All with no parameter, the active one marked (O1)", async () => {
    await open("/profile/orders?state=paid");
    const pills = $$("[data-slot='order-filter'] a");
    expect(pills.map(pillLabel)).toEqual(["All", "Pending payment", "Paid", "Processing", "Shipped", "Delivered", "Expired", "Cancelled", "Refunded"]);
    expect(pills[0]!.getAttribute("href")).toBe("/en/profile/orders");
    expect(pills[2]!.getAttribute("href")).toBe("/en/profile/orders?state=paid");
    expect(pills.filter((pill) => pill.getAttribute("aria-current")).map(pillLabel)).toEqual(["Paid"]);
    expect(listCalls[0]).toEqual({ state: "paid" });
  });

  it("shows a count chip on All and on each state that has orders, none at zero, and the total on the nav's Orders item", async () => {
    all = [card(1, { state: "paid" }), card(2, { state: "paid" }), card(3, { state: "shipped" })];
    await open();
    const pills = $$("[data-slot='order-filter'] a");
    expect(pills.map((pill) => [pillLabel(pill), chipOf(pill)])).toEqual([
      ["All", "3"],
      ["Pending payment", null],
      ["Paid", "2"],
      ["Processing", null],
      ["Shipped", "1"],
      ["Delivered", null],
      ["Expired", null],
      ["Cancelled", null],
      ["Refunded", null],
    ]);
    expect(chipOf($("[data-slot='profile-nav'] a[data-section='orders']")!)).toBe("3");
    expect(chipOf($("[data-slot='profile-nav'] a[data-section='wallet']")!)).toBeNull();
  });

  it("shows no chip on the nav or the pills when the shopper has no orders", async () => {
    all = [];
    await open();
    expect($$("[data-slot='count-chip']")).toHaveLength(0);
  });

  it("writes the counts in Persian digits in fa", async () => {
    all = [card(1, { state: "paid" }), card(2, { state: "paid" })];
    await open("/profile/orders", "fa");
    expect($$("[data-slot='order-filter'] [data-slot='count-chip']").map((chip) => chip.textContent!.trim())).toEqual(["۲", "۲"]);
  });

  it("reads an unknown state as All", async () => {
    await open("/profile/orders?state=nonsense");
    expect(listCalls[0]).toEqual({});
    expect($$("[data-slot='order-filter'] a[aria-current]").map(pillLabel)).toEqual(["All"]);
  });

  it("filters: choosing a pill asks for that state only", async () => {
    all = [card(1, { state: "paid" }), card(2, { state: "shipped" })];
    await open();
    expect($$("[data-slot='order-card']")).toHaveLength(2);
    const shipped = $$("[data-slot='order-filter'] a").find((pill) => pillLabel(pill) === "Shipped")!;
    expect(shipped.getAttribute("href")).toBe("/en/profile/orders?state=shipped");
    await useRouter().push(shipped.getAttribute("href")!);
    await settle(150);

    expect(path()).toBe("/en/profile/orders?state=shipped");
    expect(listCalls.at(-1)).toEqual({ state: "shipped" });
    expect($$("[data-slot='order-card']").map((c) => c.dataset.state)).toEqual(["shipped"]);
  });

  it("pages 10 at a time with Show more: 23 orders are 10, 20 and 23, then no button (O2)", async () => {
    all = Array.from({ length: 23 }, (_, i) => card(i + 1));
    await open();
    expect($$("[data-slot='order-card']")).toHaveLength(10);
    $("[data-slot='orders-show-more']")!.click();
    await settle();
    expect($$("[data-slot='order-card']")).toHaveLength(20);
    $("[data-slot='orders-show-more']")!.click();
    await settle();
    const ids = $$("[data-slot='order-card']").map((c) => c.dataset.orderId);
    expect(ids).toHaveLength(23);
    expect(new Set(ids).size).toBe(23);
    expect($("[data-slot='orders-show-more']")).toBeNull();
  });

  it("a failed Show more keeps the loaded cards and offers its own Retry", async () => {
    all = Array.from({ length: 12 }, (_, i) => card(i + 1));
    await open();
    listFails = "later";
    $("[data-slot='orders-show-more']")!.click();
    await settle();
    expect($$("[data-slot='order-card']")).toHaveLength(10);
    expect(text("[data-slot='profile-error']")).toContain("We couldn't load more orders.");
    listFails = "no";
    $("[data-slot='profile-retry']")!.click();
    await settle();
    expect($$("[data-slot='order-card']")).toHaveLength(12);
  });

  it("shows the empty frame with Browse the shop when there are no orders at all", async () => {
    all = [];
    await open();
    expect(text("[data-slot='empty-state'] h2")).toBe("No orders yet");
    expect($("[data-slot='orders-browse']")!.getAttribute("href")).toBe("/en/shop");
    expect($("[data-slot='order-list']")).toBeNull();
  });

  it("a filter with no match says so and offers Show all orders", async () => {
    all = [card(1, { state: "paid" })];
    await open("/profile/orders?state=refunded");
    expect(text("[data-slot='empty-state'] h2")).toBe("No Refunded orders");
    expect($("[data-slot='orders-show-all']")!.getAttribute("href")).toBe("/en/profile/orders");
    // The pills stay, so another state can be chosen.
    expect($$("[data-slot='order-filter'] a")).toHaveLength(9);
  });

  it("a failed first read shows an inline Retry in the shell, which reads again", async () => {
    listFails = "first";
    await open();
    expect($("[data-slot='profile-error']")).not.toBeNull();
    expect(text("h1")).toBe("Orders");
    listFails = "no";
    $("[data-slot='profile-retry']")!.click();
    await settle();
    expect($$("[data-slot='order-card']")).toHaveLength(2);
  });

  it("the profile nav marks Orders active and no longer 404s", async () => {
    await open();
    expect($("[data-slot='profile-nav'] [data-section='orders']")!.getAttribute("aria-current")).toBe("page");
  });
});

describe("the order dialog", () => {
  it("opens over the list on the order's address with every section in order, and closing keeps the filter (O1, O4)", async () => {
    detail = orderDetail({
      state: "shipped",
      paymentLabel: "paid",
      payBy: null,
      tracking: { code: "RR123", url: "https://tracking.post.ir/q=RR123" },
      transactions: [{ kind: "wallet_paid", amountToman: 200_000 }, { kind: "bank_paid", amountToman: 450_000, reference: "REF-9" }],
      dates: [{ key: "placed", at: "2026-10-25T08:00:00.000Z" }, { key: "paid", at: "2026-10-25T08:05:00.000Z" }, { key: "shipped", at: "2026-10-26T08:00:00.000Z" }],
      flags: { canContinue: false, canCancel: false, canRequestCancellation: false, needsRefundDestination: false },
    });
    await open(`/profile/orders/${ID}?state=paid`);
    expect(dialog()!.dataset.mode).toBe("dialog");
    expect($$("[data-slot='order-card']")).toHaveLength(2);
    expect(text("[role='dialog'] h2, [data-slot='responsive-dialog'] [id^='reka-dialog-title']")).toBe("Order 100007");
    const headings = $$("[data-slot='order-detail'] h3").map((h) => h.textContent!.trim());
    expect(headings).toEqual(["Items", "Your details", "Delivery", "Tracking", "Summary", "Transactions", "Status dates"]);
    expect(text("[data-slot='order-detail-payment']")).toBe("Paid");
    expect($$("[data-slot='order-line']")).toHaveLength(2);
    expect(text("[data-slot='order-line-placeholder']")).toBe("Image unavailable");
    expect(text("[data-slot='order-details']")).toContain("Order updates are texted to this number");
    expect(text("[data-slot='order-delivery']")).toContain("Valiasr St");
    expect(text("[data-slot='order-tracking-code']")).toBe("RR123");
    expect($("[data-slot='order-tracking-link']")!.getAttribute("href")).toBe("https://tracking.post.ir/q=RR123");
    expect(text("[data-slot='order-summary-total']")).toBe("650,000 Toman");
    expect($$("[data-slot='order-transaction']").map((row) => row.textContent!.replace(/\s+/g, " ").trim())).toEqual(["Paid from wallet200,000 Toman", "Paid at the bank ref REF-9450,000 Toman"].map((expected) => expect.stringContaining(expected.slice(0, 12))));
    expect($$("[data-slot='order-dates'] [data-slot='order-date']").map((row) => row.dataset.key)).toEqual(["placed", "paid", "shipped"]);
    $("[data-slot='responsive-dialog-close']")!.click();
    await settle(150);
    expect(path()).toBe("/en/profile/orders?state=paid");
    expect(dialog()).toBeNull();
  });

  it("opening a card goes to its address, keeping the filter, and shows the dialog", async () => {
    all = [card(7, { id: ID, state: "paid" })];
    await open("/profile/orders?state=paid");
    // The card is a real link to the address; following it (the router's own navigation) opens the dialog.
    const link = $("[data-slot='order-link']")!;
    expect(link.getAttribute("href")).toBe(`/en/profile/orders/${ID}?state=paid`);
    await useRouter().push(link.getAttribute("href")!);
    await settle(200);
    expect(path()).toBe(`/en/profile/orders/${ID}?state=paid`);
    expect(dialog()).not.toBeNull();
  });

  it("is a drawer below lg", async () => {
    await open(`/profile/orders/${ID}`, "en", false);
    expect(dialog()!.dataset.mode).toBe("drawer");
  });

  it("an unknown or foreign order shows 'Order not found' and closes back to the list (O4)", async () => {
    await open(`/profile/orders/${MISSING}`);
    expect(text("[data-slot='order-not-found'] h3")).toBe("Order not found");
    $("[data-slot='order-not-found-back']")!.click();
    await settle(150);
    expect(path()).toBe("/en/profile/orders");
  });

  it("a failed read shows a Retry that reads again", async () => {
    detailFails = true;
    await open(`/profile/orders/${ID}`);
    expect($("[data-slot='order-dialog'] [data-slot='profile-error']")).not.toBeNull();
    detailFails = false;
    $("[data-slot='order-dialog'] [data-slot='profile-retry']")!.click();
    await settle();
    expect($("[data-slot='order-detail']")).not.toBeNull();
  });

  it("shows the discount with its code, the gift wrap, a free delivery and the corrected destination note", async () => {
    detail = orderDetail({
      giftWrap: true,
      summary: { merchandiseToman: 600_000, listToman: 600_000, promotionsToman: 0, discount: { code: "TEN", toman: 60_000 }, giftWrapToman: 30_000, deliveryToman: 0, deliveryFree: true, totalToman: 570_000 },
      delivery: { ...orderDetail().delivery, correctedAt: "2026-10-25T09:00:00.000Z" },
    });
    await open(`/profile/orders/${ID}`);
    expect(text("[data-slot='order-summary-discount']")).toBe("Discount (TEN)−60,000");
    expect(text("[data-slot='order-summary']")).toContain("Free");
    expect(text("[data-slot='order-gift-wrap']")).toBe("Gift wrap included");
    expect(text("[data-slot='order-corrected']")).toMatch(/^Updated by the shop on 25 Oct 2026$/);
  });

  it("shows the promoted-price row on each promoted line and the Promotions and You saved rows, with the code on the rest", async () => {
    detail = orderDetail({
      items: [{ ...line(1), lineSubtotalToman: 600_000, listSubtotalToman: 800_000, promotionPercentage: 25 }, line(2)],
      summary: { merchandiseToman: 800_000, listToman: 1_000_000, promotionsToman: 200_000, discount: { code: "TEN", toman: 20_000 }, giftWrapToman: null, deliveryToman: 0, deliveryFree: true, totalToman: 780_000 },
    });
    await open(`/profile/orders/${ID}`);
    const [promoted, plain] = $$("[data-slot='order-line']");
    expect(promoted!.querySelector("[data-slot='promoted-price']")).not.toBeNull();
    expect(promoted!.textContent).toContain("600,000 Toman");
    expect(promoted!.querySelector("[data-slot='list-price']")!.textContent).toContain("800,000");
    expect(promoted!.querySelector("[data-slot='promotion-pill']")!.textContent).toBe("-25%");
    expect(plain!.querySelector("[data-slot='promoted-price']")).toBeNull();
    expect(text("[data-slot='order-summary-merchandise']")).toBe("1,000,000");
    expect(text("[data-slot='order-summary-promotions']")).toBe("Promotions−200,000");
    expect(text("[data-slot='order-summary-saved']")).toBe("You saved 220,000 Toman");
  });

  it("shows the pending order's hold and bank rows", async () => {
    await open(`/profile/orders/${ID}`);
    expect($$("[data-slot='order-transaction']").map((row) => row.dataset.kind)).toEqual(["hold", "bank_pending"]);
    expect(text("[data-slot='order-transaction'][data-kind='hold']")).toBe("200,000 Toman is on hold from your wallet");
    expect(text("[data-slot='order-transaction'][data-kind='bank_pending']")).toContain("Awaiting payment");
  });

  it("shows an open cancellation request and a rejection reason", async () => {
    detail = orderDetail({ state: "processing", paymentLabel: "paid", payBy: null, transactions: [], cancellationRequest: { status: "pending", requestedAt: "2026-10-25T09:00:00.000Z", rejectionReason: null, count: 1 }, flags: { canContinue: false, canCancel: false, canRequestCancellation: false, needsRefundDestination: false } });
    await open(`/profile/orders/${ID}`);
    expect(text("[data-slot='order-request-note']")).toBe("Cancellation requested on 25 Oct 2026. The shop is reviewing it.");
    expect($("[data-slot='order-footer']")).toBeNull();
  });
});

describe("the dialog's actions follow the server's flags (O5)", () => {
  const flags = (overrides: Partial<OrderDetail["flags"]>) => ({ canContinue: false, canCancel: false, canRequestCancellation: false, needsRefundDestination: false, ...overrides });

  it("a pending order offers Continue payment and Cancel order, and Continue goes to the bank", async () => {
    await open(`/profile/orders/${ID}`);
    expect(text("[data-slot='order-continue']")).toBe("Continue payment");
    expect(text("[data-slot='order-cancel']")).toBe("Cancel order");
    $("[data-slot='order-continue']")!.click();
    await settle();
    expect(navigateToMock).toHaveBeenCalledWith("https://bank.test/pay/A2", { external: true });
  });

  it("only the flagged actions appear", async () => {
    detail = orderDetail({ flags: flags({ canCancel: true }) });
    await open(`/profile/orders/${ID}`);
    expect($("[data-slot='order-continue']")).toBeNull();
    expect($("[data-slot='order-cancel']")).not.toBeNull();
  });

  it("Cancel order asks inside the dialog first, Keep order changes nothing, and confirming cancels and reads again", async () => {
    await open(`/profile/orders/${ID}`);
    $("[data-slot='order-cancel']")!.click();
    await settle();
    expect(text("[data-slot='order-cancel-question']")).toBe("Cancel this order? Funds on hold go back to your wallet.");
    expect($$("[role='alertdialog']")).toHaveLength(0);
    $("[data-slot='order-cancel-keep']")!.click();
    await settle();
    expect(cancels).toBe(0);
    expect($("[data-slot='order-cancel']")).not.toBeNull();
    $("[data-slot='order-cancel']")!.click();
    await settle();
    detail = orderDetail({ state: "cancelled", paymentLabel: "not_paid", payBy: null, transactions: [], flags: flags({}) });
    const readsBefore = detailReads;
    $("[data-slot='order-cancel-confirm']")!.click();
    await settle(150);
    expect(cancels).toBe(1);
    expect(detailReads).toBeGreaterThan(readsBefore);
    expect(text("[data-slot='order-detail'] [data-slot='order-status']")).toBe("Cancelled");
    expect(text("[data-slot='order-ended']")).toBe("Any charge is returned automatically.");
    expect($("[data-slot='order-cancel']")).toBeNull();
  });

  it("a stale 409 says the order changed and reads the dialog and the list again", async () => {
    await open(`/profile/orders/${ID}`);
    const listBefore = listCalls.length;
    cancelResult = { status: 409, code: "order_not_cancellable" };
    detail = orderDetail({ state: "expired", paymentLabel: "not_paid", payBy: null, transactions: [], flags: flags({}) });
    $("[data-slot='order-cancel']")!.click();
    await settle();
    $("[data-slot='order-cancel-confirm']")!.click();
    await settle(150);
    expect(listCalls.length).toBeGreaterThan(listBefore);
    expect(text("[data-slot='order-detail'] [data-slot='order-status']")).toBe("Expired");
    expect(text("[data-slot='order-error']")).toBe("This order changed. Here's its current status.");
  });

  it("a payment being confirmed says to try again in a minute, and a failed action shows an inline error without retrying", async () => {
    await open(`/profile/orders/${ID}`);
    cancelResult = { status: 409, code: "payment_in_progress" };
    $("[data-slot='order-cancel']")!.click();
    await settle();
    $("[data-slot='order-cancel-confirm']")!.click();
    await settle(150);
    expect(text("[data-slot='order-error']")).toBe("We're confirming a payment for this order. Try again in a minute.");
    cancelResult = { status: 500, code: "internal_error" };
    $("[data-slot='order-cancel']")!.click();
    await settle();
    $("[data-slot='order-cancel-confirm']")!.click();
    await settle(150);
    expect(text("[data-slot='order-error']")).toBe("That didn't work. Try again.");
    expect(cancels).toBe(2);
  });

  it("a refused Continue (409) says the order changed; a bank that cannot start says nothing was charged", async () => {
    await open(`/profile/orders/${ID}`);
    continueResult = { status: 502, code: "payment_start_failed" };
    $("[data-slot='order-continue']")!.click();
    await settle();
    expect(text("[data-slot='order-error']")).toBe("Couldn't start the payment. Nothing was charged.");
    continueResult = { status: 409, code: "order_not_payable" };
    $("[data-slot='order-continue']")!.click();
    await settle(150);
    expect(text("[data-slot='order-error']")).toBe("This order changed. Here's its current status.");
  });

  it("a shipped or delivered order always offers Contact the shop; its dialog ends with a Send a message link carrying the order number", async () => {
    detail = orderDetail({ state: "shipped", paymentLabel: "paid", payBy: null, transactions: [], flags: flags({}) });
    await open(`/profile/orders/${ID}`);
    expect(text("[data-slot='order-help']")).toBe("Need help with this order? Contact the shop");
    $("[data-slot='order-contact']")!.click();
    await settle();
    expect(text("[role='dialog'][data-state='open'] a[href^='tel:']")).toBeTruthy();
    const send = document.querySelector("[data-slot='contact-dialog-send']")!;
    expect(send.getAttribute("href")).toMatch(/^(\/en)?\/contact\?order=\d+$/);
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    useNuxtApp().$queryClient.clear();
    siteInfo = { hasFaqs: false };
    await open(`/profile/orders/${ID}`);
    expect(text("[data-slot='order-help']")).toBe("Need help with this order? Contact the shop");
    $("[data-slot='order-contact']")!.click();
    await settle();
    expect(document.querySelector("[data-slot='contact-dialog-send']")).not.toBeNull();
    expect(document.querySelector("[role='dialog'][data-state='open'] a[href^='tel:']")).toBeNull();
  });

  it("an expired order shows the ended note and no action", async () => {
    detail = orderDetail({ state: "expired", paymentLabel: "not_paid", payBy: null, transactions: [], flags: flags({}) });
    await open(`/profile/orders/${ID}`);
    expect(text("[data-slot='order-ended']")).toBe("Any charge is returned automatically.");
    expect($("[data-slot='order-footer'] button")).toBeNull();
  });

  it("a paid order that is not shipped has no footer action yet beyond the flags", async () => {
    detail = orderDetail({ state: "paid", paymentLabel: "paid", payBy: null, transactions: [], flags: flags({}) });
    await open(`/profile/orders/${ID}`);
    expect($("[data-slot='order-footer']")).toBeNull();
  });
});

describe("accessibility", () => {
  for (const locale of ["en", "fa"] as const) {
    it(`the list has no axe violations (${locale})`, async () => {
      all = [card(1, { state: "pending_payment", payBy: "2026-10-25T08:25:00.000Z", paymentLabel: "awaiting_payment", items: [line(1), line(2), line(3)], moreItems: 1 }), card(2)];
      await open("/profile/orders", locale);
      expect(await axeViolations(document.body)).toEqual([]);
    });
    it(`the dialog has no axe violations (${locale})`, async () => {
      await open(`/profile/orders/${ID}`, locale);
      expect(dialog()).not.toBeNull();
      expect(await axeViolations(dialog()!)).toEqual([]);
    });
  }
});
