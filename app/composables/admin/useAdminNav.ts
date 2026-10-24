import { ADMIN_NAV, type AdminNavItem } from "~~/shared/constants/admin-nav";
import { formatNavCount } from "~~/shared/schemas/admin-nav-counts";
import { currentNavItem, visibleNavGroups } from "~~/shared/utils/admin-nav";
import { useAdminNavCounts } from "./useAdminNavCounts";
import { localizedPath } from "~~/shared/utils/locale-path";

/**
 * The side menu's state: declared items filtered by the session's permissions (UX only) and by the
 * router (a page is "available" when its route exists; never a hand-flipped flag).
 */
export function useAdminNav() {
  const router = useRouter();
  const route = useRoute();
  const { locale } = useI18n();
  const { session } = useAuthSession();

  const availableRoutes = computed(() => {
    // Nuxt i18n suffixes route names with the locale (`admin-users___fa`); strip it.
    return new Set(router.getRoutes().flatMap((r) => (typeof r.name === "string" ? [r.name.replace(/___\w+$/, "")] : [])));
  });
  const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
  const groups = computed(() => visibleNavGroups(ADMIN_NAV, { permissions: permissions.value, availableRoutes: availableRoutes.value }));
  const current = computed<AdminNavItem | null>(() => currentNavItem(ADMIN_NAV, route.path));
  const hrefFor = (item: AdminNavItem) => localizedPath(item.path, locale.value === "en" ? "en" : "fa");

  // The counts are requested only while a visible item shows one.
  const wantsCounts = computed(() => groups.value.some((group) => group.items.some((item) => item.countKey)));
  const { counts } = useAdminNavCounts(wantsCounts);
  /** The item's badge text and the raw count for its accessible name; null when there is nothing to show. */
  const countFor = (item: AdminNavItem) => {
    const count = item.countKey ? counts.value[item.countKey] : undefined;
    const text = formatNavCount(count, locale.value === "en" ? "en" : "fa");
    return text && count ? { text, count } : null;
  };

  return { groups, current, hrefFor, countFor };
}
