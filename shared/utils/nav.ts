export type NavItem = "home" | "shop" | "about";
export type TabItem = NavItem | "cart" | "profile";

/** Path without locale prefix, query or hash, no trailing slash (the root is `/`). */
function barePath(path: string): string {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] === "en") segments.shift();
  return `/${segments.join("/")}`;
}

const isUnder = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/**
 * Active header item (storefront-shell spec), identical under `/en/`. FAQ is an anchor and never
 * route-active; cart, checkout, profile, sign-in and error pages activate nothing.
 */
export function activeNavItem(path: string): NavItem | null {
  const bare = barePath(path);
  if (bare === "/") return "home";
  if (isUnder(bare, "/shop") || isUnder(bare, "/perfume")) return "shop";
  if (bare === "/about") return "about";
  return null;
}

/** Active mobile tab: same rules for Home and Shop, plus Cart (cart and checkout) and Profile. */
export function activeTab(path: string): TabItem | null {
  const bare = barePath(path);
  if (isUnder(bare, "/cart") || isUnder(bare, "/checkout")) return "cart";
  if (isUnder(bare, "/profile")) return "profile";
  return activeNavItem(path);
}

/** Private user routes and the admin panel: signing out there navigates home. */
export function isPrivateUserOrAdminPath(path: string): boolean {
  const bare = barePath(path);
  return ["/cart", "/checkout", "/profile", "/wallet", "/orders", "/admin"].some((base) => isUnder(bare, base));
}
