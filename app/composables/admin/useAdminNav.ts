import { ADMIN_NAV, type AdminNavItem } from "~~/shared/constants/admin-nav";
import { currentNavItem, visibleNavGroups } from "~~/shared/utils/admin-nav";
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

  return { groups, current, hrefFor };
}
