import { defineStore } from "pinia";

/**
 * Client-owned UI state: whether an admin API call reported the session as ended. Setting it twice
 * is a no-op, so any number of concurrent 401s produce one dialog.
 */
export const useAdminSessionStore = defineStore("admin-session", {
  state: () => ({ ended: false }),
  actions: {
    end() {
      this.ended = true;
    },
  },
});
