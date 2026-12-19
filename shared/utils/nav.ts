export type NavItem = "home" | "shop" | "blog" | "about";
export type TabItem = Exclude<NavItem, "blog"> | "cart" | "profile";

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
  if (isUnder(bare, "/blog")) return "blog";
  if (bare === "/about") return "about";
  return null;
}

/** Active mobile tab: same rules for Home and Shop, plus Cart (cart and checkout) and Profile. */
export function activeTab(path: string): TabItem | null {
  const bare = barePath(path);
  if (isUnder(bare, "/cart") || isUnder(bare, "/checkout")) return "cart";
  if (isUnder(bare, "/profile")) return "profile";
  const nav = activeNavItem(path);
  return nav === "blog" ? null : nav;
}

export const PROFILE_SECTIONS = ["account", "addresses", "wallet", "orders", "favorites"] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

/** Path segment below `/profile` for each section (`account` is the parent route itself). */
export const PROFILE_SECTION_SEGMENT: Record<ProfileSection, string> = {
  account: "",
  addresses: "addresses",
  wallet: "wallet",
  orders: "orders",
  favorites: "favorites",
};

/**
 * The profile section a path belongs to (profile spec "Profile shell and section navigation"),
 * identical under `/en/`; null outside the profile and for sub-paths no section owns.
 */
export function activeProfileSection(path: string): ProfileSection | null {
  const segments = barePath(path).split("/").filter(Boolean);
  if (segments[0] !== "profile") return null;
  // An order's dialog (`/profile/orders/{id}`) belongs to Orders; no other section has a third segment.
  if (segments.length > 3 || (segments.length === 3 && segments[1] !== "orders")) return null;
  const rest = segments[1] ?? "";
  return PROFILE_SECTIONS.find((section) => PROFILE_SECTION_SEGMENT[section] === rest) ?? null;
}

/** Private user routes and the admin panel: signing out there navigates home. */
export function isPrivateUserOrAdminPath(path: string): boolean {
  const bare = barePath(path);
  return ["/cart", "/checkout", "/profile", "/admin"].some((base) => isUnder(bare, base));
}
