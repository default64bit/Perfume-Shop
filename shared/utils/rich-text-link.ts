import { isHttpUrl } from "../schemas/admin-shop-content";

// The one link policy of the constrained rich-text editor (ADR-0028). The editor's link dialog, the link
// extension's `isAllowedUri` and the server sanitizer all call this, so the three can never disagree.

/** `https`, `http` (with a host), `mailto` or `tel`; no relative, protocol-relative or any other scheme, and no whitespace inside. */
export function isAllowedLinkUrl(value: string): boolean {
  const url = value.trim();
  if (url === "" || /\s/.test(url)) return false;
  if (/^https?:/i.test(url)) return isHttpUrl(url);
  return /^(mailto|tel):[^\s]+$/i.test(url);
}
