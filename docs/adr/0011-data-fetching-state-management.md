# ADR-0011: Data fetching and state management

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

- Server state (anything from the API): `useFetch` / `useAsyncData` in pages and composables for SSR-friendly reads with a stable key; `$fetch` for event-driven mutations (button clicks, form submits). Never `$fetch` at setup top level (causes double fetching on SSR).
- Wrap non-trivial fetching in feature composables (`useProducts()`), so pages stay declarative.
- Shared client state: `useState` for small SSR-safe shared values; Pinia only when state is genuinely app-wide and complex (cart, UI preferences). Do not mirror server data into Pinia.
- Forms: validated with the shared zod schemas (ADR-0008) through a form library (VeeValidate or similar), showing server-side field errors from the 422 response.
- Mutations invalidate or refresh affected keys explicitly (`refreshNuxtData`).
- Anything not safe to serialize (class instances, functions) stays out of `useState` and payloads.

## Consequences

- Positive: SSR works without hydration mismatches; minimal global state.
- Negative: must be disciplined about keys and refresh after mutation.
