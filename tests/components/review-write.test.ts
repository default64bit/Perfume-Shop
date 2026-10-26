import { readBody } from "h3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import ReviewViewerState from "~/components/shop/ReviewViewerState.vue";
import { clearReviewDrafts } from "~/composables/useMyReview";
import { AUTH_SESSION_KEY } from "~/composables/useAuthSession";
import { useReviewComposerStore } from "~/stores/review-composer";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

const { toastSuccess, toastError } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

const PERFUME = "0190a000-0000-7000-8000-0000000000a1";
let state: "none" | "pending" | "verified" = "none";
let lookups = 0;
let posts: unknown[] = [];
let postStatus = 201;
registerEndpoint(`/api/v1/me/reviews/${PERFUME}`, {
  method: "GET",
  handler: () => {
    lookups += 1;
    return { status: state };
  },
});
registerEndpoint(`/api/v1/me/reviews/${PERFUME}`, {
  method: "POST",
  handler: async (event) => {
    posts.push(await readBody(event));
    event.node.res.statusCode = postStatus;
    if (postStatus === 201) {
      state = "pending";
      return { status: "pending" };
    }
    if (postStatus === 409) state = "pending";
    return { statusCode: postStatus, data: { code: "x" } };
  },
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(signedIn: boolean, route = "/en/perfume/royal") {
  useNuxtApp().$queryClient.setQueryData(AUTH_SESSION_KEY, signedIn ? { loggedIn: true, user: { givenName: null, familyName: null, isAdmin: false, permissions: [] } } : { loggedIn: false });
  const wrapper = await mountSuspended(ReviewViewerState, { props: { perfumeId: PERFUME, slug: "royal" }, route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const $ = (selector: string) => document.body.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(selector)];
const click = async (el: HTMLElement | null) => {
  el!.click();
  await settle();
};
const type = async (text: string) => {
  const area = $("[data-slot='review-text']") as HTMLTextAreaElement;
  area.value = text;
  area.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
const star = (n: number) => $$("[data-slot='review-star']")[n - 1]!;

describe("review viewer states and composer", () => {
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    useSignInDialogStore().$reset();
    useReviewComposerStore().clear();
    clearReviewDrafts();
    state = "none";
    lookups = 0;
    posts = [];
    postStatus = 201;
    toastSuccess.mockClear();
    toastError.mockClear();
    await useNuxtApp().$i18n.setLocale("en");
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("viewer states", () => {
    it("shows a guest the sign-in bar, makes no call, and opens the sign-in dialog with a review intent", async () => {
      await mount(false);
      expect(lookups).toBe(0);
      expect($("[data-slot='review-write']")).toBeNull();
      const bar = $("[data-slot='review-sign-in']")!;
      expect(bar.textContent?.trim()).toBe("Sign in to write a review");
      await click(bar);
      const store = useSignInDialogStore();
      expect(store.isOpen).toBe(true);
      expect(store.intent).toMatchObject({ kind: "review", payload: { perfumeId: PERFUME, slug: "royal" }, returnPath: "/en/perfume/royal" });
      expect(posts).toEqual([]);
    });

    it("offers the Write a review pill to a signed-in shopper with no active review", async () => {
      await mount(true);
      expect(lookups).toBe(1);
      expect($("[data-slot='review-write']")?.textContent?.trim()).toBe("Write a review");
      expect($("[data-slot='review-sign-in']")).toBeNull();
    });

    it("shows the Waiting line and no control for a pending review", async () => {
      state = "pending";
      await mount(true);
      expect($("[data-slot='review-waiting']")?.textContent?.trim()).toBe("Waiting for verification. It stays hidden until an admin verifies it.");
      expect($("[data-slot='review-write']")).toBeNull();
    });

    it("shows the muted reviewed line and no control for a verified review", async () => {
      state = "verified";
      await mount(true);
      expect($("[data-slot='review-reviewed']")?.textContent?.trim()).toBe("You have reviewed this perfume.");
      expect($("[data-slot='review-write']")).toBeNull();
    });

    it("speaks Persian in the Persian locale", async () => {
      await useNuxtApp().$i18n.setLocale("fa");
      await mount(true, "/perfume/royal");
      expect($("[data-slot='review-write']")?.textContent?.trim()).toBe("نوشتن نظر");
    });
  });

  describe("composer", () => {
    const open = async () => {
      await mount(true);
      await click($("[data-slot='review-write']"));
    };

    it("opens a dialog titled Write a review with five unchosen stars and a 0 / 1000 counter", async () => {
      await open();
      const dialog = $("[role='dialog']")!;
      expect(dialog.textContent).toContain("Write a review");
      expect($$("[data-slot='review-star']").map((s) => s.getAttribute("aria-label"))).toEqual(["1 of 5 stars", "2 of 5 stars", "3 of 5 stars", "4 of 5 stars", "5 of 5 stars"]);
      expect($$("[data-slot='review-star']").filter((s) => s.getAttribute("aria-checked") === "true")).toHaveLength(0);
      expect($("[data-slot='review-count']")?.textContent?.trim()).toBe("0 / 1000");
      expect($("[role='radiogroup']")).not.toBeNull();
    });

    it("validates inline, sends nothing, and focuses the stars when the ranking is missing", async () => {
      await open();
      await type("Lovely");
      await click($("[data-slot='review-submit']"));
      expect(posts).toEqual([]);
      expect($("[data-slot='review-ranking-error']")?.textContent?.trim()).toBe("Choose a ranking");
      expect(document.activeElement).toBe(star(1));
    });

    it("shows 'Write a few words' and focuses the text for blank text", async () => {
      await open();
      await click(star(4));
      await type("   ");
      await click($("[data-slot='review-submit']"));
      expect(posts).toEqual([]);
      expect($("[data-slot='review-text-error']")?.textContent?.trim()).toBe("Write a few words");
      expect(document.activeElement).toBe($("[data-slot='review-text']"));
    });

    it("caps the text at 1,000 characters and counts live", async () => {
      await open();
      await type("a".repeat(1001));
      expect(($("[data-slot='review-text']") as HTMLTextAreaElement).value).toHaveLength(1000);
      expect($("[data-slot='review-count']")?.textContent?.trim()).toBe("1000 / 1000");
      await type("abc");
      expect($("[data-slot='review-count']")?.textContent?.trim()).toBe("3 / 1000");
    });

    it("sends the review, shows the Review sent toast, closes, and switches the card to Waiting", async () => {
      await open();
      await click(star(4));
      expect(star(4).getAttribute("aria-checked")).toBe("true");
      await type("Warm and long lasting.");
      await click($("[data-slot='review-submit']"));
      expect(posts).toEqual([{ ranking: 4, body: "Warm and long lasting." }]);
      expect(toastSuccess).toHaveBeenCalledWith("Review sent", { description: "An admin verifies it before it is shown." });
      expect($("[role='dialog']")).toBeNull();
      expect($("[data-slot='review-waiting']")).not.toBeNull();
      expect($("[data-slot='review-write']")).toBeNull();
    });

    it("switches the card on a 409 without an error toast", async () => {
      postStatus = 409;
      await open();
      await click(star(5));
      await type("Another one");
      await click($("[data-slot='review-submit']"));
      expect(toastError).not.toHaveBeenCalled();
      expect(toastSuccess).not.toHaveBeenCalled();
      expect($("[data-slot='review-waiting']")).not.toBeNull();
    });

    it("keeps the form and the text on another error, with an error toast", async () => {
      postStatus = 500;
      await open();
      await click(star(2));
      await type("Keep this text");
      await click($("[data-slot='review-submit']"));
      expect(toastError).toHaveBeenCalledTimes(1);
      expect($("[role='dialog']")).not.toBeNull();
      expect(($("[data-slot='review-text']") as HTMLTextAreaElement).value).toBe("Keep this text");
      expect(star(2).getAttribute("aria-checked")).toBe("true");
    });

    it("keeps an in-memory draft across closing and reopening", async () => {
      await open();
      await click(star(3));
      await type("Half written");
      await click($("[data-slot='review-close']"));
      expect($("[role='dialog']")).toBeNull();
      await click($("[data-slot='review-write']"));
      expect(($("[data-slot='review-text']") as HTMLTextAreaElement).value).toBe("Half written");
      expect(star(3).getAttribute("aria-checked")).toBe("true");
    });

    it("moves between stars with the arrow keys", async () => {
      await open();
      star(1).focus();
      star(1).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await settle();
      expect(document.activeElement).toBe(star(2));
    });
  });

  describe("guest intent after sign-in", () => {
    it("opens an empty composer for the same perfume and stores nothing", async () => {
      useReviewComposerStore().ask(PERFUME);
      await mount(true);
      expect($("[role='dialog']")).not.toBeNull();
      expect(($("[data-slot='review-text']") as HTMLTextAreaElement).value).toBe("");
      expect($$("[data-slot='review-star']").filter((s) => s.getAttribute("aria-checked") === "true")).toHaveLength(0);
      expect(posts).toEqual([]);
    });

    it("does not open when an active review exists, and shows its state", async () => {
      state = "pending";
      useReviewComposerStore().ask(PERFUME);
      await mount(true);
      expect($("[role='dialog']")).toBeNull();
      expect($("[data-slot='review-waiting']")).not.toBeNull();
    });

    it("ignores a request for another perfume", async () => {
      useReviewComposerStore().ask("0190a000-0000-7000-8000-0000000000b2");
      await mount(true);
      expect($("[role='dialog']")).toBeNull();
    });
  });
});
