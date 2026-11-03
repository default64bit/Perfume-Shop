# ADR-0032: Admin reordering uses Atlassian Pragmatic drag and drop with a Move menu

- **Status:** Accepted
- **Date:** 2026-11-01
- **Deciders:** Product owner; Admin Dashboard and shop analytics wayfinder map (GitHub #344, tickets #347, #353)

## Context

Admins reorder Dashboard modules in a wrapping grid of mixed widths, in RTL `fa` and LTR `en`. The FAQ list (`.specs/shop-content/spec.md`) needs drag-and-drop ordering too, and is not built yet. `package.json` has no drag-and-drop library; the Highlights editor uses up/down buttons on purpose.

WCAG 2.2 SC 2.5.7 requires a single-pointer alternative to dragging. Reka UI's menu trigger opens on pointer-down, so it would swallow a drag that starts on it.

## Decision

1. **`@atlaskit/pragmatic-drag-and-drop` 4.0.0** with `-hitbox` 3.0.0 and `-live-region` 2.1.0, at exact versions. `-auto-scroll` is added only if a long page needs it.
2. **One admin composable** maps the hitbox's physical closest edge to "before" or "after" using the container's `dir`. The Dashboard grid and the FAQ list share it.
3. **Every sortable item also has a visible Move menu** (to start, earlier, later, to end). It is a separate control from the drag grip, and it is the keyboard path.
4. **Every move**, by drag or by menu, is announced in the admin's language through the live region.

## Alternatives considered

- **`@dnd-kit/vue`.** Pre-1.0 and about 37 KB.
- **SortableJS-based libraries.** RTL grid bugs and no keyboard path.
- **Hand-rolled native drag.** Hitbox, touch and announcement work the library already does.

## Consequences

- **Positive:**
  - about 10 KB;
  - works in RTL and in a wrapping, mixed-width grid (verified in the prototype in `fa`, `en` and a one-column list);
  - one composable for both lists.
- **Negative / trade-offs:**
  - there is no keyboard dragging; the Move menu is the keyboard path;
  - touch uses the browser's long-press;
  - versions are pinned because the entry paths changed across majors.
- **Follow-up (done 2026-11-03):** the owner signed off the Move menu next to the FAQ drag handle; the FAQ spec (`.specs/shop-content/spec.md`, `.specs/admin-shop-content/spec.md` "FAQ tab") now names it.
