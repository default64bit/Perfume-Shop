import { defineStore } from "pinia";
import { toast } from "vue-sonner";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";
import {
  CART_KEY,
  addToLines,
  decrementLine,
  incrementLine,
  parseCart,
  removeLine,
  serializeCart,
  totalBottles,
  type AddOutcome,
  type CartLine,
} from "~~/shared/utils/cart";

type LineKey = Pick<CartLine, "perfumeId" | "sizeMl">;
export type AddResult = AddOutcome | "sizeMissing";

/**
 * The browser-local cart (shop-page spec "Cart store"; cart spec): client-owned state in one
 * localStorage key, independent of the session and never server-side. It is empty on the server and
 * in the server HTML; `hydrate()` fills it after mount, so nothing about the cart can shift the
 * layout or leak into a shared-cached page. Every save resets the seven-day expiry. If storage is
 * blocked or full the cart keeps working in memory and an error toast says it was not saved.
 */
export const useCartStore = defineStore("cart", {
  state: () => ({ lines: [] as CartLine[], hydrated: false }),
  getters: {
    totalBottles: (state) => totalBottles(state.lines),
  },
  actions: {
    /** Reads the stored cart (client only). Expired or corrupt content is discarded. */
    hydrate() {
      if (!import.meta.client) return;
      this.load();
      this.hydrated = true;
    },
    load() {
      try {
        this.apply(localStorage.getItem(CART_KEY));
      } catch {
        // Blocked storage: the in-memory cart is all there is.
      }
    },
    /** Replaces the lines from a stored value (also used by the cross-tab `storage` event). */
    apply(raw: string | null) {
      const parsed = parseCart(raw, Date.now());
      this.lines = parsed.status === "ok" ? parsed.lines : [];
      if (parsed.status === "expired" || parsed.status === "corrupt") {
        try {
          localStorage.removeItem(CART_KEY);
        } catch {
          // Nothing to clean up in blocked storage.
        }
      }
    },
    /** Keeps this tab in step with another tab's save. */
    onStorage(event: { key: string | null; newValue: string | null }) {
      if (event.key === null) this.lines = [];
      else if (event.key === CART_KEY) this.apply(event.newValue);
    },
    persist() {
      try {
        if (this.lines.length === 0) localStorage.removeItem(CART_KEY);
        else localStorage.setItem(CART_KEY, serializeCart(this.lines, Date.now()));
      } catch {
        toast.error(useNuxtApp().$i18n.t("cart.errors.storage"));
      }
    },
    commit(lines: CartLine[]) {
      this.lines = lines;
      this.persist();
    },
    /**
     * Adds one bottle of the perfume in the chosen size at the price in `detail`. Rules and their
     * toasts: an unavailable perfume, a line already at 5, a full cart. A success shows no toast.
     */
    add(detail: PerfumeDetail, sizeMl: number): AddResult {
      const size = detail.sizes.find((candidate) => candidate.ml === sizeMl);
      const image = detail.images[0];
      if (!size || !image) {
        this.notify("sizeMissing");
        return "sizeMissing";
      }
      const result = addToLines(
        this.lines,
        {
          perfumeId: detail.id,
          slug: detail.slug,
          name: { ...detail.name },
          image: { url: image.url, alt: { ...image.alt }, width: image.width, height: image.height },
          sizeMl,
          unitPriceToman: size.priceToman,
          listPriceToman: size.listPriceToman,
          promotionPercentage: detail.promotion?.percentage ?? null,
        },
        detail.unavailable,
      );
      if (result.outcome === "added" || result.outcome === "incremented") this.commit(result.lines);
      else this.notify(result.outcome);
      return result.outcome;
    },
    increment(key: LineKey) {
      const result = incrementLine(this.lines, key);
      if (result.outcome === "incremented") this.commit(result.lines);
      else if (result.outcome === "max") this.notify("max");
    },
    /** One fewer; at quantity 1 this removes the line. */
    decrement(key: LineKey) {
      this.commit(decrementLine(this.lines, key));
    },
    remove(key: LineKey) {
      this.commit(removeLine(this.lines, key));
    },
    /** Removes the lines of an order that was created (checkout); the others stay. */
    removeMany(keys: LineKey[]) {
      this.commit(keys.reduce((lines, key) => removeLine(lines, key), this.lines));
    },
    notify(reason: Exclude<AddResult, "added" | "incremented">) {
      const { t } = useNuxtApp().$i18n;
      toast.error(t(`cart.errors.${reason}`));
    },
  },
});
