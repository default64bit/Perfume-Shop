/**
 * Which storefront chrome sets exist (storefront-shell spec). The page HTML is shared-cached and
 * identical for every visitor, so the server cannot know the viewport: until hydration BOTH sets are
 * rendered and CSS (`max-lg:hidden` / `lg:hidden`) shows the right one from the first paint, so
 * nothing shifts and nothing flashes. After hydration only the set matching the viewport remains, so
 * the DOM then holds one set of landmarks and focus targets.
 */
export function chromeSets(hydrated: boolean, isDesktop: boolean): { desktop: boolean; mobile: boolean } {
  if (!hydrated) return { desktop: true, mobile: true };
  return { desktop: isDesktop, mobile: !isDesktop };
}
