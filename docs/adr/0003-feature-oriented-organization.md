# ADR-0003: Feature-oriented organization

- **Status:** Accepted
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

- shadcn-vue primitives remain in `app/components/ui/`. Figma-aligned reusable storefront wrappers live in `app/components/design-system/`, storefront domain components in `app/components/shop/`, and admin-specific compositions in `app/components/admin/`. Generic non-domain components may live in `app/components/common/`. These folders are consistent with Accepted ADR-0012 and the design-system specification.
- Cross-feature code goes in `app/utils/` or `server/utils/` only when it is genuinely shared; do not create abstractions solely to meet an arbitrary usage count.
- Do not introduce Nuxt layers for v1 unless a concrete need is documented in a new ADR.

## Consequences

- Positive: a feature is easy to find, review, test, and delete.
- Negative: naming discipline required; a feature's files are still spread across directories by framework design.
