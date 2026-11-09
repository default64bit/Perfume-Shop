// A shop filter group's title (icon and name). While the group has a selection, the text and icon take
// the group's accent colour (a `text-shop-accent-*` class); at rest the name is ink and the icon muted.
const TITLE_BASE = "flex items-center gap-2 text-sm font-medium transition-colors motion-reduce:transition-none";

/** Classes of a filter title: the group's accent while the group is active. */
export function filterTitleClass(active: boolean, accent: string): string {
  return `${TITLE_BASE} ${active ? accent : "text-shop-ink"}`;
}

/** Classes of the icon beside a filter title: muted at rest, the title's colour while active. */
export function filterTitleIconClass(active: boolean): string {
  return `size-4.5 shrink-0 ${active ? "" : "text-shop-muted"}`.trim();
}
