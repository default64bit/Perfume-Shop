# ADR-0011: Data fetching and state management

- **Status:** Accepted
- **Date:** 2026-10-15

## Context

The constitution requires Vue Query for API-backed server state. `@tanstack/vue-query` is not yet in the current `package.json`; add it intentionally with a compatible version and update the lockfile before implementation. Nuxt SSR still needs a deliberate hydration/dehydration strategy so server-rendered data is reused on the client rather than immediately fetched twice.

## Decision

- Use `@tanstack/vue-query` for API-backed server state: reads use `useQuery`; event-driven writes use `useMutation`. Pages and components do not independently call `fetch`, `$fetch`, or another HTTP client for application data.
- Put query keys, query functions, mutations, invalidation, and feature-specific request logic in composables (for example, `useProducts()`), keeping pages declarative.
- `$fetch` MAY be used as the underlying same-origin HTTP transport inside a query function or mutation function defined in a feature composable; it MUST NOT be called directly from a page/component as a second data-fetching system.
- Query functions MUST use same-origin `/api/v1/...` URLs. Upstream service URLs and credentials MUST remain server-only.
- SSR-enabled queries MUST use Nuxt-compatible Vue Query hydration/dehydration (or an equivalently specified integration) so fresh server-fetched data is reused during hydration. Query keys MUST include all inputs that change the result and MUST not contain secrets or user-identifying data unnecessarily.
- Mutations MUST invalidate or update all affected query keys explicitly. Do not mirror API data into Pinia.
- Shared client state: use Nuxt `useState` for small SSR-safe values; use Pinia only for genuinely app-wide client state such as UI preferences or a client-owned cart. Do not store API cache data in Pinia.
- Forms use shared Zod schemas (ADR-0008) and a form library such as VeeValidate, and display server-side field errors from the API response.
- Values unsafe to serialize (class instances, functions, secrets) MUST NOT be placed in Nuxt payloads or hydrated query data.

## Consequences

- Positive: one explicit cache/invalidation model, consistent pending/error states, and shared server/client query behavior.
- Negative: SSR hydration and authenticated cache isolation must be implemented carefully; tests must verify no duplicate initial request and no cross-user cache leakage.
