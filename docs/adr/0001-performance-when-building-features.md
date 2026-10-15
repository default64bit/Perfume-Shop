---
status: accepted
---

# Performance is part of every feature, not a later pass

When building a section or feature, design for SSR reuse, avoid duplicate client fetches of still-valid data, paginate lists, lazy-load heavy below-fold UI where appropriate, and keep images on `@nuxt/image` with sensible formats. Do not introduce unnecessary client-only waterfalls or oversized client bundles for a single section. Aligns with constitution Principle VIII.

## Consequences

- New fetch regions should prefer server-friendly data APIs and Vue Query cache keys that hydrate from SSR.
- Feature PRs are expected to call out load behavior (what is SSR’d, what Suspense covers, what is deferred).
