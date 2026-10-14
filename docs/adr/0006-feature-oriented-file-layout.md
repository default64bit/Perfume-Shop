---
status: accepted
---

# Feature-oriented placement of components and files

Place files for readability and future growth: shadcn primitives stay in `app/components/ui/<name>`; storefront composites live under `app/components/shop` (or a clear feature folder when a domain grows large enough); pages stay thin and compose sections; composables and Pinia stores sit in `app/composables` and `app/stores`; Nitro routes and server utils stay under `server/`. Prefer co-locating a section with its skeleton and small private pieces over dumping unrelated widgets at the top level.

## Consequences

- New UI is reviewed for location as well as behavior: primitives vs shop composite vs page-only fragment.
- Avoid one-off components in `pages/` that should be reusable; avoid putting domain logic inside `ui/` primitives.
