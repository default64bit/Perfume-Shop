import { localizedPath } from "./locale-path";

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function bare(path: string): { locale: "fa" | "en"; path: string } {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  const segments = pathname.split("/").filter(Boolean);
  const locale = segments[0] === "en" ? "en" : "fa";
  if (locale === "en") segments.shift();
  return { locale, path: `/${segments.join("/")}` };
}

const isSignInPath = (path: string) => {
  const { path: p } = bare(path);
  return p === "/sign-in" || p.startsWith("/sign-in/");
};

/**
 * The only accepted shape is a same-origin path with a single leading `/`: no scheme, no `//`, no
 * backslash, no control characters (also after one round of percent-decoding), and never the
 * sign-in page itself. Anything else becomes `fallback` (the home page by default).
 */
export function sanitizeReturnPath(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string" || !raw.startsWith("/")) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return fallback;
  }
  for (const value of [raw, decoded]) {
    if (value.startsWith("//") || value.includes("\\") || CONTROL.test(value)) return fallback;
  }
  if (isSignInPath(raw)) return fallback;
  return raw;
}

const PRIVATE_USER_ROUTES = ["/profile", "/orders", "/wallet", "/checkout"];

export interface PrivateRouteInput {
  /** Request path as received, with any locale prefix. */
  path: string;
  /** Raw query string including the leading `?`, or an empty string. */
  search: string;
  /** The `redirect` query value, when the path is the sign-in page. */
  redirect: unknown;
  signedIn: boolean;
}

/**
 * Where the server should 302 a page request, or null to continue. A guest (or expired session)
 * opening a private user route goes to `/sign-in?redirect=<path>`; a signed-in visitor opening the
 * sign-in page goes to the sanitized redirect. The cart stays public and `/admin` keeps its 404.
 */
export function privateRouteRedirect(input: PrivateRouteInput): string | null {
  const { locale, path } = bare(input.path);
  if (path === "/sign-in") {
    return input.signedIn ? sanitizeReturnPath(input.redirect, localizedPath("/", locale)) : null;
  }
  if (input.signedIn) return null;
  const isPrivate = PRIVATE_USER_ROUTES.some((base) => path === base || path.startsWith(`${base}/`));
  if (!isPrivate) return null;
  const target = `${input.path}${input.search}`;
  return `${localizedPath("/sign-in", locale)}?redirect=${encodeURIComponent(target)}`;
}
