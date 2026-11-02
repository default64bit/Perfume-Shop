import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import PerfumeReviews from "~/components/shop/PerfumeReviews.vue";
import type { PerfumeReview, PerfumeReviewsPage } from "~~/shared/schemas/perfume-reviews";

const review = (n: number, over: Partial<PerfumeReview> = {}): PerfumeReview => ({ id: `r${n}`, ranking: 5, body: `Review ${n}`, buyer: false, authorInitial: "A", ...over });
const page = (from: number, count: number, nextCursor: string | null): PerfumeReviewsPage => ({ items: Array.from({ length: count }, (_, i) => review(from + i)), nextCursor });

let requests: Record<string, unknown>[] = [];
let respond: (query: Record<string, unknown>) => PerfumeReviewsPage | "error" = () => page(1, 3, null);
registerEndpoint("/api/v1/catalog/perfumes/royal-oud/reviews", (event) => {
  const query = getQuery(event) as Record<string, unknown>;
  requests.push(query);
  const out = respond(query);
  if (out === "error") {
    event.node.res.statusCode = 500;
    return { code: "internal_error" };
  }
  return out;
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(rating: { average: number | null; count: number }, route = "/en/perfume/royal-oud", props: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(PerfumeReviews, { props: { slug: "royal-oud", rating, ...props }, route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type W = Awaited<ReturnType<typeof mount>>;
const rows = (w: W) => w.findAll("[data-slot='review']");
const bodies = (w: W) => rows(w).map((row) => row.get("[data-slot='review-body']").text());

describe("PerfumeReviews", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    requests = [];
    respond = () => page(1, 3, null);
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("header", () => {
    it("shows the heading, the one-decimal average and the verified count from the rating", async () => {
      const wrapper = await mount({ average: 4.7, count: 3 });
      expect(wrapper.get("[data-slot='reviews-title']").text()).toBe("Reviews");
      expect(wrapper.get("[data-slot='reviews-average']").text()).toBe("4.7");
      expect(wrapper.get("[data-slot='reviews-count']").text()).toBe("3 verified");
    });

    it("rounds the full-precision average to one decimal", async () => {
      const wrapper = await mount({ average: 4.6666666, count: 6 });
      expect(wrapper.get("[data-slot='reviews-average']").text()).toBe("4.7");
    });

    it("fills each star in proportion to the average (4.7: four full stars and 70% of the fifth)", async () => {
      const wrapper = await mount({ average: 4.7, count: 3 });
      const fills = wrapper.findAll("[data-slot='reviews-stars'] [data-slot='star-fill']").map((fill) => fill.attributes("style"));
      expect(fills).toEqual(["width: 100%;", "width: 100%;", "width: 100%;", "width: 100%;", "width: 70%;"]);
      expect(wrapper.get("[data-slot='reviews-stars']").attributes("aria-label")).toBe("4.7 out of 5 stars");
    });

    it("uses Persian digits and a Persian decimal separator in Persian", async () => {
      const wrapper = await mount({ average: 4.7, count: 12 }, "/perfume/royal-oud");
      expect(wrapper.get("[data-slot='reviews-title']").text()).toBe("نظرات");
      expect(wrapper.get("[data-slot='reviews-average']").text()).toBe("۴٫۷");
      expect(wrapper.get("[data-slot='reviews-count']").text()).toContain("۱۲");
    });

    it("takes the average and count from the rating, not from the loaded page", async () => {
      respond = () => page(1, 10, "next");
      const wrapper = await mount({ average: 3.25, count: 12 });
      expect(rows(wrapper)).toHaveLength(10);
      expect(wrapper.get("[data-slot='reviews-average']").text()).toBe("3.3");
      expect(wrapper.get("[data-slot='reviews-count']").text()).toBe("12 verified");
    });

    it("renders the heading with the tag the host asks for", async () => {
      const wrapper = await mount({ average: 4, count: 1 }, "/en/perfume/royal-oud", { headingTag: "h3" });
      expect(wrapper.get("h3[data-slot='reviews-title']").exists()).toBe(true);
    });
  });

  describe("rows", () => {
    it("shows the initial, the stars, the Buyer pill when earned and the full text with its line breaks", async () => {
      respond = () => ({
        items: [review(1, { authorInitial: "S", ranking: 4, buyer: true, body: "Line one\nLine two that is long and keeps wrapping instead of being cut" }), review(2, { authorInitial: "M", ranking: 5 })],
        nextCursor: null,
      });
      const wrapper = await mount({ average: 4.5, count: 2 });
      const [first, second] = rows(wrapper);
      expect(first!.get("[data-slot='review-avatar']").text()).toBe("S");
      expect(first!.get("[data-slot='review-stars']").attributes("aria-label")).toBe("4 out of 5 stars");
      expect(first!.get("[data-slot='review-buyer']").text()).toBe("Buyer");
      expect(first!.get("[data-slot='review-body']").text()).toBe("Line one\nLine two that is long and keeps wrapping instead of being cut");
      expect(first!.get("[data-slot='review-body']").classes()).toContain("whitespace-pre-line");
      expect(first!.get("[data-slot='review-body']").classes()).not.toContain("truncate");
      expect(second!.find("[data-slot='review-buyer']").exists()).toBe(false);
    });

    it("shows a neutral avatar, never a letter or a number, when the author has no name", async () => {
      respond = () => ({ items: [review(1, { authorInitial: null })], nextCursor: null });
      const wrapper = await mount({ average: 5, count: 1 });
      const avatar = wrapper.get("[data-slot='review-avatar']");
      expect(avatar.text()).toBe("");
      expect(avatar.find("svg").exists()).toBe(true);
      expect(avatar.attributes("aria-hidden")).toBe("true");
    });

    it("lists the reviews in the order the API returns them", async () => {
      const wrapper = await mount({ average: 5, count: 3 });
      expect(bodies(wrapper)).toEqual(["Review 1", "Review 2", "Review 3"]);
      expect(requests).toEqual([{}]);
    });
  });

  describe("Show more reviews", () => {
    it("is absent when there is no further page", async () => {
      const wrapper = await mount({ average: 5, count: 3 });
      expect(wrapper.find("[data-slot='reviews-more']").exists()).toBe(false);
    });

    it("loads the next cursor page on activation and appends it without duplicates", async () => {
      respond = (query) => (query.cursor === "c1" ? page(10, 3, null) : page(1, 10, "c1"));
      // The second page repeats review 10, as a review verified in between could cause.
      const wrapper = await mount({ average: 4.6, count: 12 });
      expect(rows(wrapper)).toHaveLength(10);
      const more = wrapper.get("[data-slot='reviews-more']");
      expect(more.text()).toBe("Show more reviews");
      await more.trigger("click");
      await settle();
      expect(requests).toEqual([{}, { cursor: "c1" }]);
      expect(bodies(wrapper)).toEqual(Array.from({ length: 12 }, (_, i) => `Review ${i + 1}`));
      expect(wrapper.find("[data-slot='reviews-more']").exists()).toBe(false);
      expect(wrapper.get("[data-slot='reviews-live']").text()).toBe("2 more reviews loaded");
    });

    it("keeps the loaded reviews on a failed page and recovers on Retry", async () => {
      let fail = true;
      respond = (query) => (query.cursor === "c1" ? (fail ? "error" : page(11, 2, null)) : page(1, 10, "c1"));
      const wrapper = await mount({ average: 4.6, count: 12 });
      await wrapper.get("[data-slot='reviews-more']").trigger("click");
      await settle();
      expect(rows(wrapper)).toHaveLength(10);
      expect(wrapper.get("[data-slot='reviews-more-error']").text()).toContain("We couldn't load more reviews.");
      fail = false;
      await wrapper.get("[data-slot='reviews-more-error'] button").trigger("click");
      await settle();
      expect(rows(wrapper)).toHaveLength(12);
      expect(wrapper.find("[data-slot='reviews-more-error']").exists()).toBe(false);
    });
  });

  describe("no verified reviews", () => {
    it("shows five empty stars, 'No ratings yet', the empty state and no number", async () => {
      respond = () => ({ items: [], nextCursor: null });
      const wrapper = await mount({ average: null, count: 0 });
      expect(wrapper.find("[data-slot='reviews-average']").exists()).toBe(false);
      expect(wrapper.find("[data-slot='reviews-count']").exists()).toBe(false);
      expect(wrapper.get("[data-slot='reviews-no-rating']").text()).toBe("No ratings yet");
      const fills = wrapper.findAll("[data-slot='reviews-stars'] [data-slot='star-fill']").map((fill) => fill.attributes("style"));
      expect(fills).toEqual(["width: 0%;", "width: 0%;", "width: 0%;", "width: 0%;", "width: 0%;"]);
      expect(wrapper.get("[data-slot='reviews-empty']").text()).toContain("No reviews yet");
      expect(wrapper.get("[data-slot='reviews-empty']").text()).toContain("The stars stay empty until an admin verifies one.");
      expect(wrapper.find("[data-slot='review']").exists()).toBe(false);
    });

    it("says so in Persian", async () => {
      respond = () => ({ items: [], nextCursor: null });
      const wrapper = await mount({ average: null, count: 0 }, "/perfume/royal-oud");
      expect(wrapper.get("[data-slot='reviews-no-rating']").text()).toBe("هنوز امتیازی ثبت نشده");
      expect(wrapper.get("[data-slot='reviews-empty']").text()).toContain("هنوز نظری ثبت نشده");
    });

    it("does not call the API when the rating says there is nothing to load", async () => {
      await mount({ average: null, count: 0 });
      expect(requests).toEqual([]);
    });
  });

  describe("loading and failure", () => {
    it("shows an error with Retry when the first page fails, and the rows after Retry", async () => {
      let fail = true;
      respond = () => (fail ? "error" : page(1, 2, null));
      const wrapper = await mount({ average: 5, count: 2 });
      expect(wrapper.get("[data-slot='reviews-error']").text()).toContain("We couldn't load the reviews.");
      expect(wrapper.find("[data-slot='review']").exists()).toBe(false);
      fail = false;
      await wrapper.get("[data-slot='reviews-error'] button").trigger("click");
      await settle();
      expect(rows(wrapper)).toHaveLength(2);
      expect(wrapper.find("[data-slot='reviews-error']").exists()).toBe(false);
    });

    it("keeps the header while the rows fail", async () => {
      respond = () => "error";
      const wrapper = await mount({ average: 4.7, count: 3 });
      expect(wrapper.get("[data-slot='reviews-average']").text()).toBe("4.7");
    });
  });

  it("renders the footer slot below the list for the viewer states", async () => {
    const wrapper = await mountSuspended(PerfumeReviews, {
      props: { slug: "royal-oud", rating: { average: 5, count: 3 } },
      slots: { footer: () => "viewer-state" },
      route: "/en/perfume/royal-oud",
    });
    mounted.push(wrapper);
    await settle();
    expect(wrapper.get("[data-slot='reviews-footer']").text()).toBe("viewer-state");
  });
});
