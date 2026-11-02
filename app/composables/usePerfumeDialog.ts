import { catalogLinks } from "~~/shared/utils/catalog-routes";
import { dialogHistoryState, localeOfPath, perfumeSlugOfPath, withLocale } from "~~/shared/utils/perfume-dialog";
import type { PathLocale } from "~~/shared/utils/locale-path";
import { usePerfumeDialogStore } from "~/stores/perfume-dialog";

/** The dialog needs room: below `lg` a card tap navigates to the dedicated page instead. */
const DESKTOP_QUERY = "(min-width: 1024px)";

export interface OpenPerfumeOptions {
  /** The id of the control that opens it (a card's slug): focus returns to `[data-perfume-opener="{id}"]`. */
  opener?: string;
  /** The page behind the dialog; defaults to the current address (the shop and its filters). */
  background?: string;
}

/**
 * The one opener of the product dialog (shop-page spec "Product dialog over the shop grid"). It knows
 * a perfume and a background path, not "the shop", so the landing page, the mega menu and favorites
 * can adopt it later. It only pushes or replaces a history entry; the store follows the router, so the
 * dialog opens, closes and reopens (Back, Forward) from the entry alone.
 */
export function usePerfumeDialog() {
  const store = usePerfumeDialogStore();
  const router = useRouter();
  const { locale } = useI18n();
  // Read at call time, not captured: the language can change while this instance lives (the footer's
  // language menu), and the perfume's address must follow it.
  const perfumePath = (slug: string) => catalogLinks(locale.value === "en" ? "en" : "fa").perfume(slug);

  /** Client only, with a page-load token, and wide enough for a dialog. */
  const canOpen = () => import.meta.client && store.token !== null && window.matchMedia(DESKTOP_QUERY).matches;

  const stateFor = (background: string, depth: number, opener: string | null) => dialogHistoryState({ token: store.token!, background, depth, opener });

  /**
   * Shows the perfume in the dialog. From the page it pushes one entry (depth 1); from inside the
   * dialog it replaces the current entry (same background and depth), so Back, X and Esc all agree.
   * Returns false when no dialog can open (phone width, no token): the caller lets the link navigate.
   */
  function open(slug: string, options: OpenPerfumeOptions = {}): boolean {
    if (!canOpen()) return false;
    const path = perfumePath(slug);
    if (store.isOpen && store.backgroundPath) {
      void router.replace({ path, state: stateFor(store.backgroundPath, store.depth, options.opener ?? store.opener) });
    } else {
      void router.push({ path, state: stateFor(options.background ?? router.currentRoute.value.fullPath, 1, options.opener ?? null) });
    }
    return true;
  }

  /** X, Esc and an outside click: back to the entry the dialog was opened from, so history ends where it began. */
  function close() {
    if (store.isOpen) router.go(-store.depth);
  }

  /** A renamed slug: corrects the address in place (no new entry); the dialog stays open. */
  function replaceSlug(slug: string) {
    if (!store.isOpen || !store.backgroundPath) return;
    void router.replace({ path: perfumePath(slug), state: stateFor(store.backgroundPath, store.depth, store.opener) });
  }

  /** A perfume that is no longer public: a full page load, so the server answers the real 404. */
  function reloadForServerAnswer() {
    window.location.assign(router.currentRoute.value.fullPath);
  }

  /**
   * Switching language with the dialog open replaces the entry with the other locale's perfume URL and
   * a localized background, so the dialog stays open and the page behind switches language too.
   * Returns false when no dialog is open (the caller navigates normally).
   */
  function switchLocale(target: PathLocale): boolean {
    if (!store.isOpen || !store.backgroundPath) return false;
    const slug = perfumeSlugOfPath(router.currentRoute.value.path);
    if (!slug) return false;
    if (localeOfPath(router.currentRoute.value.path) === target) return true;
    void router.replace({ path: withLocale(router.currentRoute.value.path, target), state: stateFor(withLocale(store.backgroundPath, target), store.depth, store.opener) });
    return true;
  }

  return { isOpen: computed(() => store.isOpen), open, close, replaceSlug, reloadForServerAnswer, switchLocale, canOpen };
}
