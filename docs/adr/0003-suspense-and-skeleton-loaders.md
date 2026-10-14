---
status: accepted
---

# Suspense per fetch section with skeleton fallbacks

Each page or layout section that owns a fetch must use Vue `<Suspense>` so regions load independently; one slow section must not block the rest of the page. The Suspense `#fallback` for that section must be a skeleton loader that approximates the final layout (size and structure), not a blank area or a full-page spinner. Each region still owns its own failure UI. Aligns with constitution Principle X and extends it with an explicit skeleton fallback rule.

## Consequences

- Feature sections that call `useAsyncData` / Vue Query in a child async component are wrapped in Suspense with a co-located `*Skeleton.vue` (or shared skeleton under `app/components/ui` / `shop`).
- Avoid a single page-level Suspense that masks the whole view behind one loader.
