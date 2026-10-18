export type Surface = "storefront" | "admin";

const LOCALE_PREFIX = "en";

/**
 * Which visual surface a URL belongs to (ADR-0024): strip the locale prefix, then the first
 * segment `admin` means the admin; everything else is the storefront. Pure, so the server
 * render and client navigation always agree.
 */
export function surfaceForPath(path: string): Surface {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  const segments = pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());
  if (segments[0] === LOCALE_PREFIX) segments.shift();
  return segments[0] === "admin" ? "admin" : "storefront";
}
