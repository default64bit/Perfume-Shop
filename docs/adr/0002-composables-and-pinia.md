---
status: accepted
---

# Composables for reuse; Pinia for shared client state

Follow current Nuxt and Vue practices: reusable logic lives in `app/composables`; pages and components call composables instead of copying code. Shared client state that any part of the app may need (cart, session-facing UI flags, locale-adjacent client prefs) lives in Pinia stores under `app/stores`. Page-local `ref`/`reactive` is only for state no other part needs. Remote request data stays in Vue Query (constitution Principle XI) and is not duplicated into Pinia unless another region needs it as client state. Aligns with constitution Principle X.

## Consequences

- Cart and similar app-wide state move to Pinia when more than one layout/page region must share them; composables may wrap store access for a clean API.
- Cross-cutting helpers (formatting, filters, auth UI helpers) go in composables, not inline in pages.
