import { readDialogState } from "~~/shared/utils/perfume-dialog";
import { usePerfumeDialogStore } from "~/stores/perfume-dialog";

/**
 * Whether the current history entry is a product dialog of this page load. Read straight from
 * `history.state`: the router has already written it when it asks about scrolling, which happens
 * before `afterEach` updates the store.
 */
export function isPerfumeDialogEntry(): boolean {
  if (!import.meta.client) return false;
  return readDialogState(window.history.state, usePerfumeDialogStore().token) !== null;
}
