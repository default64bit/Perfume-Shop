# ADR-0025: CSP for shared-cached pages

- **Status:** Accepted
- **Date:** 2026-10-18
- **Deciders:** Product owner (wayfinder CSP ticket)
- **Supplements:** ADR-0016 (ADR-0016's text is unchanged and stays Accepted)

## Context

`nuxt-security` defaults to `script-src 'strict-dynamic' 'nonce-{{nonce}}'` and mints one nonce per request inside the cached handler, so a cached `swr` entry would replay one nonce to every visitor; its own hashing runs only during prerender (`nuxt-security` 2.6.0). ADR-0023 makes the SEO pages shared-cached.

## Decision

- `nonce: false` globally. One Nitro plugin (`server/plugins/csp.ts`) computes SHA-256 hashes of every inline `<script>` and `<style>` element in the rendered body and the SRI `integrity` of external scripts/modulepreloads, and writes them into the CSP header of that same response. Implementation note: the plugin hooks `beforeResponse`, not `render:response`, because `nuxt-security` sorts its plugins after app plugins and its SRI plugin still rewrites the body on `render:response`; only `beforeResponse` sees the final bytes. A cached page is hashed again from the same cached body, so the policy always matches. `nuxt-security`'s own CSP header and nonce are disabled (`nonce: false`, `contentSecurityPolicy: false`); its SRI plugin supplies the `integrity` values that the hashes reference. In dev the plugin omits `'strict-dynamic'` (Vite's scripts carry no integrity) and allows runtime `<style>` injection. `__NUXT_DATA__` and JSON-LD are data blocks and not CSP-governed.
- Policy: `script-src 'self' 'strict-dynamic' <hashes>`, `script-src-attr 'none'`, no `'unsafe-inline'`/`'unsafe-eval'` in `script-src`; `style-src 'self' <style hashes>` with `style-src-attr 'unsafe-inline'` (Vue `:style` and Reka positioning; attributes cannot execute script). `img-src` also allows `blob:` for previews of locally picked files (catalog import thumbnails); `img-src`/`media-src` add the origin of `public.mediaBaseUrl`; `connect-src` and reporting use the GlitchTip origin only when a DSN is configured; fonts `'self'`. Other `nuxt-security` defaults stay. No third-party origin in v1 without a spec change.
- Enforced (not report-only) in every environment; `report-uri` points at the GlitchTip Security Endpoint only when a DSN exists; a missing DSN never blocks startup, CI or readiness. Local dev adds the Vite HMR websocket to `connect-src`.
- CI: a per-route-class integration test (every inline hash is in the header; no `nonce-`; two requests to an `swr` route yield identical body and CSP), a Playwright `securitypolicyviolation` listener on the production build, a negative control that blocks an injected inline script, and a unit test that `report-uri` exists only with a DSN.
- Implementers MUST verify (not assume): how `nuxt-security` takes runtime-config origins (if it cannot, the plugin builds those directives), hook ordering against `50-updateCsp`/`70-securityHeaders`, and that Nuxt's inline-script inventory equals what the integration test sees.

## Alternatives considered

- Nonce for private pages and hashes for cached pages: a route accidentally moved into `swr` would silently replay a nonce.
- Report-only CSP: delays real protection.

## Consequences

- Positive: no per-request secret to leak; the static color-mode script and `window.__NUXT__` need no build-time hash pinning.
- Negative: a custom render-time plugin to maintain; `style-src-attr 'unsafe-inline'` is a documented relaxation.
