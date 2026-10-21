import { defineStore } from "pinia";
import { readDialogState } from "~~/shared/utils/perfume-dialog";

/**
 * Client-owned state of the product dialog (shop-page spec "Product dialog over the shop grid"): the
 * background page behind it, how many history steps away that page is, and the control that opened it.
 * It is written only from the router's `afterEach` (`plugins/perfume-dialog.ts`), never by the opener,
 * so Back, Forward and a refresh all end up in the same place. A store, not a module-level ref, so
 * nothing leaks between server requests; it is always closed on the server.
 */
export const usePerfumeDialogStore = defineStore("perfume-dialog", {
  state: () => ({
    /** Minted once per page load on the client; null on the server. */
    token: null as string | null,
    backgroundPath: null as string | null,
    depth: 0,
    opener: null as string | null,
  }),
  getters: {
    isOpen: (state) => state.backgroundPath !== null,
  },
  actions: {
    /** Reads the current history entry: open only when it carries this page load's token and a background that resolves. */
    sync(historyState: unknown, resolves: (path: string) => boolean) {
      const entry = readDialogState(historyState, this.token);
      if (entry && resolves(entry.bg)) {
        this.backgroundPath = entry.bg;
        this.depth = entry.depth;
        this.opener = entry.opener;
      } else {
        this.backgroundPath = null;
        this.depth = 0;
        this.opener = null;
      }
    },
  },
});
