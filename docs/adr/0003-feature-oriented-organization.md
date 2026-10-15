# ADR-0003: Feature-oriented organization

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

Organizing purely by type (all components together, all services together) scales poorly: one feature touches many distant folders. Nuxt's file-based routing and auto-import conventions constrain how far we can go with fully vertical slices.

## Decision

We will group by feature inside each Nuxt directory, using the same feature name everywhere:

```
app/components/product/ProductCard.vue
app/composables/product/useProducts.ts
app/pages/products/index.vue
server/api/v1/products/index.get.ts
server/services/product.service.ts
server/repositories/product.repository.ts
server/database/schema/product.ts
shared/schemas/product.ts
tests/integration/product/...
```

- Generic, feature-agnostic UI lives in `app/components/ui/` (shadcn-vue) and `app/components/common/`.
- Cross-feature code goes in `app/utils/` or `server/utils/` only when used by 3 or more features.
- If the app grows into clearly separate domains (e.g. storefront and admin), extract them as Nuxt layers under `layers/<name>/` rather than inventing a new convention.

## Consequences

- Positive: a feature is easy to find, review, test, and delete.
- Negative: naming discipline required; a feature's files are still spread across directories by framework design.
