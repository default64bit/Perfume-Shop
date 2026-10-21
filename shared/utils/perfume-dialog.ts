import { localizedPath, type PathLocale } from "./locale-path";

/**
 * The modal-route model of the product dialog (shop-page spec "Product dialog over the shop grid",
 * docs/research/dialog-over-page-routing.md). A client-only opener pushes the perfume's own URL with
 * this state on the history entry; the dialog is shown only when the entry's `tok` equals the token
 * minted for the current page load, so a refresh, a pasted link and a new tab never match.
 */
// A type alias, not an interface, so it is assignable to the router's `HistoryState`.
export type DialogHistoryState = {
  /** Minted once per page load, client only. */
  tok: string;
  /** The page behind the dialog: a same-origin path with its query (the shop and its filters). */
  bg: string;
  /** History steps between the background page and this entry: closing goes back this many. */
  depth: number;
  /** The id of the control that opened the dialog, so focus can return to it. */
  opener: string | null;
};

const MAX_PATH_LENGTH = 2048;
const MAX_DEPTH = 100;

/** A same-origin path: starts with one slash, no backslash, no scheme, bounded length. */
export function isSafeBackground(path: unknown): path is string {
  return typeof path === "string" && path.length > 0 && path.length <= MAX_PATH_LENGTH && path.startsWith("/") && !path.startsWith("//") && !path.includes("\\");
}

export function dialogHistoryState(input: { token: string; background: string; depth: number; opener?: string | null }): DialogHistoryState {
  return { tok: input.token, bg: input.background, depth: input.depth, opener: input.opener ?? null };
}

/**
 * The dialog state of a history entry, or null when the entry is not a dialog of this page load.
 * `raw` is `history.state` (which also holds the router's own keys, ignored here).
 */
export function readDialogState(raw: unknown, token: string | null): DialogHistoryState | null {
  if (!token || typeof raw !== "object" || raw === null) return null;
  const { tok, bg, depth, opener } = raw as Record<string, unknown>;
  if (tok !== token || !isSafeBackground(bg)) return null;
  if (typeof depth !== "number" || !Number.isInteger(depth) || depth < 1 || depth > MAX_DEPTH) return null;
  return { tok, bg, depth, opener: typeof opener === "string" && opener ? opener : null };
}

/** The slug of `/perfume/{slug}` or `/en/perfume/{slug}` (query and hash ignored); null for any other path. */
export function perfumeSlugOfPath(path: string): string | null {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  const match = /^(?:\/en)?\/perfume\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

export function localeOfPath(path: string): PathLocale {
  return /^\/en(?:[/?#]|$)/.test(path) ? "en" : "fa";
}

/** The same path, with its query and hash, in another locale. */
export function withLocale(path: string, target: PathLocale): string {
  const unprefixed = localeOfPath(path) === "en" ? path.replace(/^\/en(?=[/?#]|$)/, "") : path;
  const [, pathname = "", tail = ""] = /^([^?#]*)(.*)$/.exec(unprefixed) ?? [];
  return `${localizedPath(pathname || "/", target)}${tail}`;
}

/** An unmodified click of the primary button that nothing else has handled: the only click that opens the dialog. */
export function isPlainPrimaryClick(event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented;
}
