import { adminPwaPaths, badgeAction } from "~~/shared/utils/admin-pwa";
import { listenForInstall } from "~/composables/admin/useAdminInstall";

type BadgeNavigator = Navigator & { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/**
 * The admin as an installable app (admin-shell spec "Installable admin app"). Called once by the admin layout, so
 * storefront pages never link a manifest or register a worker: this locale's manifest link (with credentials, so the
 * admin gate sees the session), this locale's worker registration, the install-prompt listener, and the app badge
 * that follows the unread count where the browser supports it. `registration` is for the push slice (#440).
 */
export function useAdminPwa(unread: Ref<number>) {
  const { locale } = useI18n();
  const paths = computed(() => adminPwaPaths(locale.value === "en" ? "en" : "fa"));
  useHead(() => ({ link: [{ rel: "manifest", href: paths.value.manifest, crossorigin: "use-credentials" }] }));

  const registration = shallowRef<ServiceWorkerRegistration | null>(null);
  const applyBadge = (count: number) => {
    const nav = navigator as BadgeNavigator;
    const action = badgeAction(count);
    const call = action.kind === "set" ? nav.setAppBadge?.(action.count) : nav.clearAppBadge?.();
    void call?.catch(() => undefined);
  };

  onMounted(() => {
    listenForInstall();
    if ("serviceWorker" in navigator) {
      // The scope has no trailing slash so the dashboard URL itself is inside; the worker answers with Service-Worker-Allowed.
      navigator.serviceWorker
        .register(paths.value.worker, { scope: paths.value.scope })
        .then((value) => (registration.value = value))
        .catch(() => undefined);
    }
    applyBadge(unread.value);
  });
  watch(unread, (count) => {
    if (import.meta.client) applyBadge(count);
  });
  return { registration };
}
