import { defineStore } from "pinia";

export type HeaderOverlayId = "cart" | "menu" | "avatar" | "language";

/**
 * Client-owned UI state: which header overlay is open. At most one at a time (storefront-shell spec,
 * "One overlay at a time"), so opening one closes whichever was open before.
 */
export const useHeaderOverlayStore = defineStore("header-overlay", {
  state: () => ({ active: null as HeaderOverlayId | null }),
  actions: {
    open(id: HeaderOverlayId) {
      this.active = id;
    },
    /** Closes `id` only if it is the open one, so a late close never dismisses a newer overlay. */
    close(id: HeaderOverlayId) {
      if (this.active === id) this.active = null;
    },
    closeAll() {
      this.active = null;
    },
  },
});
