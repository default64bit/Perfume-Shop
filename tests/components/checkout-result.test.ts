import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { formatTime } from "~~/shared/utils/format-date";
import App from "~/app.vue";
import type { PaymentOutcomeResponse } from "~~/shared/schemas/payment-outcome";
import { axeViolations } from "./support/axe";

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateToMock);

// The result page's status card (checkout spec "Callback, settlement and the result page"; "Pop + draw").
const ID = "0190a000-0000-7000-8000-0000000000dd";
let outcome: PaymentOutcomeResponse;
let failure: { status: number; code: string } | null;
let reads: number;
let continueResult: { status: number; code?: string; redirectUrl?: string };
let continues: number;
let cancelResult: { status: number; code?: string };
let cancels: number;

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: "Rad", isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint(`/api/v1/me/orders/${ID}/payment-outcome`, () => {
  reads += 1;
  if (failure) throw createError({ statusCode: failure.status, statusMessage: "x", data: { code: failure.code } });
  return outcome;
});

registerEndpoint(`/api/v1/me/orders/${ID}/payment/redirect`, {
  method: "POST",
  handler: () => {
    continues += 1;
    if (continueResult.status !== 200) throw createError({ statusCode: continueResult.status, statusMessage: "x", data: { code: continueResult.code } });
    return { redirectUrl: continueResult.redirectUrl };
  },
});

registerEndpoint(`/api/v1/me/orders/${ID}/cancel`, {
  method: "POST",
  handler: () => {
    cancels += 1;
    if (cancelResult.status !== 200) throw createError({ statusCode: cancelResult.status, statusMessage: "x", data: { code: cancelResult.code } });
    return { status: "cancelled" };
  },
});

const paid = (overrides: Partial<PaymentOutcomeResponse> = {}): PaymentOutcomeResponse => ({
  outcome: "paid",
  orderNumber: 100007,
  deadlineAt: null,
  canContinue: false,
  canCancel: false,
  payableTotalToman: 850_000,
  walletToman: 850_000,
  startFailed: false,
  items: [
    { perfumeNameFa: "عنبر", perfumeNameEn: "Amber", sizeMl: 50, quantity: 2, lineSubtotalToman: 800_000 },
    { perfumeNameFa: "ماه", perfumeNameEn: "Moon", sizeMl: 30, quantity: 1, lineSubtotalToman: 50_000 },
  ],
  ...overrides,
});

let reducedMotion = false;
function stubMedia() {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: (query.includes("min-width: 1024px")) || (reducedMotion && query.includes("prefers-reduced-motion")), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async (ms = 80) => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openResult(locale: "fa" | "en" = "en") {
  stubMedia();
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(App, { route: `${locale === "en" ? "/en" : ""}/checkout/result/${ID}`, attachTo: document.body });
  mounted.push(wrapper);
  await settle(120);
}
const $ = (selector: string) => document.body.querySelector<HTMLElement>(`[data-page='checkout-result'] ${selector}`);
const text = (selector: string) => $(selector)?.textContent?.trim();

describe("checkout result page", () => {
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    outcome = paid();
    failure = null;
    reads = 0;
    continues = 0;
    cancels = 0;
    cancelResult = { status: 200 };
    continueResult = { status: 200, redirectUrl: "/dev/mock-gateway/MOCK-000002-xyz" };
    navigateToMock.mockReset();
    reducedMotion = false;
  });
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the paid card: icon, order tag, title, how it was paid, View order and Continue shopping", async () => {
    await openResult();
    expect($("[data-slot='checkout-result']")!.dataset.outcome).toBe("paid");
    expect(text("[data-slot='result-tag']")).toBe("Order 100007");
    expect(text("h1")).toBe("Order placed");
    expect(text("[data-slot='result-body']")).toBe("Paid in full from your wallet.");
    expect($("[data-slot='result-view-order']")!.getAttribute("href")).toBe(`/en/profile/orders/${ID}`);
    expect($("[data-slot='result-continue']")!.getAttribute("href")).toBe("/en/shop");
    expect(document.head.innerHTML).toContain("noindex");
    expect(reads).toBe(1);
  });

  it("folds the items and the total into an 'Items · total' disclosure", async () => {
    await openResult();
    expect(text("[data-slot='result-items'] summary")).toBe("Items · 850,000 Toman");
    expect(($("[data-slot='result-items']") as HTMLDetailsElement).open).toBe(false);
    expect(document.body.querySelectorAll("[data-slot='result-item']")).toHaveLength(2);
    expect(text("[data-slot='result-item']")).toContain("Amber, 50 ml × 2");
    expect(text("[data-slot='result-item']")).toContain("800,000 Toman");
  });

  it("says what was paid where when the bank paid part", async () => {
    outcome = paid({ walletToman: 300_000 });
    await openResult();
    expect(text("[data-slot='result-body']")).toBe("Paid 300,000 Toman from your wallet and 550,000 Toman at the bank.");
  });

  it("pops the circle and draws the tick, announcing 'Order placed' politely", async () => {
    await openResult();
    expect($("[data-slot='result-icon']")!.dataset.animate).toBe("true");
    expect($("[data-slot='result-tick']")!.dataset.draw).toBe("true");
    expect(text("[data-slot='result-live']")).toBe("Order placed");
    expect($("[data-slot='result-live']")!.getAttribute("aria-live")).toBe("polite");
  });

  it("under reduced motion the tick appears drawn, with no animation, and 'Order placed' is still announced", async () => {
    reducedMotion = true;
    await openResult();
    expect($("[data-slot='result-icon']")!.dataset.animate).toBeUndefined();
    expect($("[data-slot='result-tick']")!.dataset.draw).toBeUndefined();
    expect(text("[data-slot='result-live']")).toBe("Order placed");
  });

  it("a waiting order shows the checking card with Refresh, which reads again; nothing polls", async () => {
    outcome = paid({ outcome: "pending" });
    await openResult();
    expect(text("h1")).toBe("Checking your payment...");
    expect($("[data-slot='result-tick']")).toBeNull();
    $("[data-slot='result-refresh']")!.click();
    await settle();
    expect(reads).toBe(2);
    await settle(400);
    expect(reads).toBe(2);
  });

  it("an order that ended shows that it is no longer payable, without the tick", async () => {
    outcome = paid({ outcome: "ended" });
    await openResult();
    expect(text("h1")).toBe("This order is no longer payable");
    expect($("[data-slot='result-tick']")).toBeNull();
    expect($("[data-slot='result-continue']")).not.toBeNull();
  });

  describe("an order still owing the bank", () => {
    const deadline = "2026-10-25T11:05:00.000Z";
    const waiting = (overrides: Partial<PaymentOutcomeResponse> = {}) => paid({ outcome: "not_completed", deadlineAt: deadline, canContinue: true, walletToman: 0, ...overrides });

    it("a payment that did not complete says by when to pay, and Continue payment goes to the bank", async () => {
      outcome = waiting();
      await openResult();
      expect(text("h1")).toBe("Payment not completed");
      expect(text("[data-slot='result-body']")).toBe(`Pay by ${formatTime(deadline, "en")}`);
      expect($("[data-slot='result-tick']")).toBeNull();
      $("[data-slot='result-pay-again']")!.click();
      await settle();
      expect(continues).toBe(1);
      expect(navigateToMock).toHaveBeenCalledWith("/dev/mock-gateway/MOCK-000002-xyz", { external: true });
      expect($("[data-slot='result-view-order']")).not.toBeNull();
    });

    it("a payment that could not start says nothing was charged and offers Try again", async () => {
      outcome = waiting({ startFailed: true });
      await openResult();
      expect(text("h1")).toBe("Couldn't start the payment");
      expect(text("[data-slot='result-body']")).toBe(`Nothing was charged. Pay by ${formatTime(deadline, "en")}.`);
      expect(text("[data-slot='result-pay-again']")).toBe("Try again");
    });

    it("offers no retry when the order can no longer be paid", async () => {
      outcome = waiting({ canContinue: false });
      await openResult();
      expect($("[data-slot='result-pay-again']")).toBeNull();
      expect(text("[data-slot='result-body']")).toBe("This order can't be paid any more.");
      expect($("[data-slot='result-view-order']")).not.toBeNull();
    });

    it("single-link pending and failed states show deadline, original-tab/fresh-checkout guidance, and Cancel order in English and Persian", async () => {
      // Single-link pending: shows deadline, directs to original bank tab, offers Cancel order
      outcome = paid({ outcome: "pending", deadlineAt: deadline, canContinue: false, canCancel: true, walletToman: 0 });
      await openResult("en");
      expect(text("[data-slot='result-body']")).toContain(formatTime(deadline, "en"));
      expect(text("[data-slot='result-body']")).toContain("original bank tab");
      expect($("[data-slot='result-cancel']")).not.toBeNull();
      expect($("[data-slot='result-pay-again']")).toBeNull();

      await openResult("fa");
      expect(text("[data-slot='result-body']")).toContain(formatTime(deadline, "fa"));
      expect($("[data-slot='result-cancel']")).not.toBeNull();

      // Single-link definitive failure: no Continue payment, keeps Cancel order, explains fresh checkout
      outcome = waiting({ canContinue: false, canCancel: true });
      await openResult("en");
      expect($("[data-slot='result-pay-again']")).toBeNull();
      expect($("[data-slot='result-cancel']")).not.toBeNull();
      expect(text("[data-slot='result-body']")).toContain("fresh checkout");

      // Under review: warns against paying again without promising automatic reversal
      outcome = paid({ outcome: "under_review", canContinue: false, canCancel: false, walletToman: 0 });
      await openResult("en");
      expect(text("[data-slot='result-body']")).toContain("do not pay again");
      await openResult("fa");
      expect(text("[data-slot='result-body']")).toContain("دوباره پرداخت نکنید");
    });

    it("a refused retry says why: still not started, or no longer payable (and the card is read again)", async () => {
      outcome = waiting({ startFailed: true });
      await openResult();
      continueResult = { status: 502, code: "payment_start_failed" };
      $("[data-slot='result-pay-again']")!.click();
      await settle();
      expect(text("[data-slot='result-continue-error']")).toBe("Couldn't start the payment. Nothing was charged.");
      expect(navigateToMock).not.toHaveBeenCalled();
      continueResult = { status: 409, code: "order_not_payable" };
      outcome = paid({ outcome: "ended" });
      $("[data-slot='result-pay-again']")!.click();
      await settle();
      expect(reads).toBe(2);
      expect(text("h1")).toBe("This order is no longer payable");
    });

    describe("cancelling the order", () => {
      const dialog = () => document.body.querySelector<HTMLElement>("[role='alertdialog']");
      const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("[role='alertdialog'] button")].find((b) => b.textContent?.trim() === label);

      it("offers Cancel order beside Continue payment, and asks before doing anything", async () => {
        outcome = waiting({ canCancel: true });
        await openResult();
        expect(text("[data-slot='result-cancel']")).toBe("Cancel order");
        expect($("[data-slot='result-pay-again']")).not.toBeNull();
        $("[data-slot='result-cancel']")!.click();
        await settle();
        expect(dialog()?.textContent).toContain("Cancel this order?");
        expect(dialog()?.textContent).toContain("Funds on hold go back to your wallet.");
        expect(cancels).toBe(0);
        button("Keep order")!.click();
        await settle();
        expect(cancels).toBe(0);
        expect(dialog()).toBeNull();
        expect(text("h1")).toBe("Payment not completed");
      });

      it("confirming cancels, reads the order again and shows it as ended, announcing the cancel", async () => {
        outcome = waiting({ canCancel: true });
        await openResult();
        $("[data-slot='result-cancel']")!.click();
        await settle();
        outcome = paid({ outcome: "ended", canCancel: false, walletToman: 0 });
        button("Cancel order")!.click();
        await settle(200);
        expect(cancels).toBe(1);
        expect(reads).toBe(2);
        expect(text("h1")).toBe("This order is no longer payable");
        expect($("[data-slot='result-cancel']")).toBeNull();
        expect(text("[data-slot='result-live']")).toBe("Order cancelled");
        expect(navigateToMock).not.toHaveBeenCalled();
      });

      it("a payment being confirmed says to try again in a minute and reads the order again", async () => {
        outcome = waiting({ canCancel: true });
        await openResult();
        $("[data-slot='result-cancel']")!.click();
        await settle();
        cancelResult = { status: 409, code: "payment_in_progress" };
        outcome = paid({ outcome: "pending", canCancel: false, walletToman: 0 });
        button("Cancel order")!.click();
        await settle(200);
        expect(reads).toBe(2);
        expect(text("h1")).toBe("Checking your payment...");
        expect(text("[data-slot='result-cancel-error']")).toBe("We're confirming a payment for this order. Try again in a minute.");
      });

      it("an order that cannot be cancelled any more says so, and a failed request says to try again", async () => {
        outcome = waiting({ canCancel: true });
        await openResult();
        $("[data-slot='result-cancel']")!.click();
        await settle();
        cancelResult = { status: 500, code: "internal_error" };
        button("Cancel order")!.click();
        await settle(200);
        expect(text("[data-slot='result-cancel-error']")).toBe("We couldn't cancel the order. Try again.");
        expect(reads).toBe(1);
        $("[data-slot='result-cancel']")!.click();
        await settle();
        cancelResult = { status: 409, code: "order_not_cancellable" };
        outcome = paid({ outcome: "ended", canCancel: false, walletToman: 0 });
        button("Cancel order")!.click();
        await settle(200);
        expect(reads).toBe(2);
        expect(text("h1")).toBe("This order is no longer payable");
      });

      it("has no Cancel order when the server says it cannot be cancelled (under review keeps only View order)", async () => {
        outcome = waiting({ canCancel: false });
        await openResult();
        expect($("[data-slot='result-cancel']")).toBeNull();
      });

      it("a payment that could not start can be cancelled too", async () => {
        outcome = waiting({ startFailed: true, canCancel: true });
        await openResult();
        expect(text("[data-slot='result-cancel']")).toBe("Cancel order");
      });

      it("has no axe violations with the confirm open (en and fa)", async () => {
        for (const locale of ["en", "fa"] as const) {
          outcome = waiting({ canCancel: true });
          await openResult(locale);
          $("[data-slot='result-cancel']")!.click();
          await settle();
          expect(dialog()).not.toBeNull();
          // The page behind a modal is aria-hidden by design; the dialog itself is what is checked.
          expect(await axeViolations(dialog()!)).toEqual([]);
          mounted.splice(0).forEach((w) => w.unmount());
          document.body.innerHTML = "";
        }
      });
    });

    it("a payment under review needs nothing more from the shopper, and has no retry", async () => {
      outcome = paid({ outcome: "under_review", deadlineAt: deadline, walletToman: 0 });
      await openResult();
      expect(text("h1")).toBe("We couldn't confirm the payment yet");
      expect(text("[data-slot='result-body']")).toBe("The shop will check it. Nothing more is needed from you.");
      expect($("[data-slot='result-pay-again']")).toBeNull();
      expect($("[data-slot='result-refresh']")).toBeNull();
    });

    it("a replaced link says any charge is returned", async () => {
      outcome = paid({ outcome: "replaced", deadlineAt: deadline, walletToman: 0 });
      await openResult();
      expect(text("h1")).toBe("This payment link was replaced");
      expect(text("[data-slot='result-body']")).toBe("Any charge is returned automatically.");
    });
  });

  it("another shopper's or an unknown order is 'Order not found'", async () => {
    failure = { status: 404, code: "order_not_found" };
    await openResult();
    expect(text("[data-slot='result-not-found'] h1")).toBe("Order not found");
    expect($("[data-slot='checkout-result']")).toBeNull();
  });

  it("a failed read shows a Retry that reads again", async () => {
    failure = { status: 500, code: "internal_error" };
    await openResult();
    expect($("[data-slot='profile-error']")).not.toBeNull();
    failure = null;
    $("[data-slot='profile-retry']")!.click();
    await settle();
    expect($("[data-slot='checkout-result']")).not.toBeNull();
  });

  it("renders Persian digits and copy in fa", async () => {
    await openResult("fa");
    expect(text("[data-slot='result-tag']")).toBe("سفارش ۱۰۰۰۰۷");
    expect(text("h1")).toBe("سفارش ثبت شد");
    expect(text("[data-slot='result-items'] summary")).toBe("کالاها · ۸۵۰٬۰۰۰ تومان");
    expect($("[data-slot='result-view-order']")!.getAttribute("href")).toBe(`/profile/orders/${ID}`);
  });

  for (const locale of ["en", "fa"] as const) {
    it(`has no axe violations (${locale})`, async () => {
      await openResult(locale);
      ($("[data-slot='result-items']") as HTMLDetailsElement).open = true;
      expect(await axeViolations(document.body)).toEqual([]);
    });
  }
});
