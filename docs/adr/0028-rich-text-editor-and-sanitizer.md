# ADR-0028: Rich-text editor, server sanitizer and link policy

- **Status:** Accepted
- **Date:** 2026-10-26
- **Deciders:** Product owner (wayfinder map GitHub #273, tickets "Rich-text editor and server sanitizer" and "About content model and public contract")
- **Supplements:** ADR-0016 (its text is unchanged and stays Accepted) and ADR-0025

## Context

`.specs/shop-content/spec.md` requires a constrained rich-text editor for the About body (and later the policy pages) with server-side sanitization, because client-side validation alone is insufficient. ADR-0016 allows `v-html` only after sanitization and names DOMPurify as the example. The About page is a shared-cached SEO page (ADR-0023) whose hash-based CSP (ADR-0025, `nonce: false`, `style-src 'self' <style hashes>`) blocks any `<style>` element that is created at runtime, because such an element has no hash. The server is Nitro without a browser DOM. Research on the branch `research/about-editor-sanitizer` (`docs/research/about-editor-sanitizer.md`, never merged) compared the options and reproduced the findings below.

## Decision

- **Editor:** we will use **Tiptap 3** (ProseMirror) in the admin, assembled from individual extensions on one shared version, never the starter kit: document, paragraph, text, heading limited to levels 2 and 3, bullet list, ordered list, list item, link and undo/redo. The editor schema allows only those nodes and one mark (the link, reduced to its `href` attribute), so nothing else can be typed, commanded or pasted. The editor runs **client-only** through a dynamic import so it never ships in storefront bundles and never runs in Nitro. It sets its text direction per field (`rtl` for the Persian editor, `ltr` for the English one).
- **Server sanitizer:** we will use **`sanitize-html`** (pure JavaScript, no DOM) with a strict allow-list: tags `h2`, `h3`, `p`, `ul`, `ol`, `li`, `a`; attribute `href` (and a fixed `rel`) on `a` only; schemes `http`, `https`, `mailto`, `tel`; no protocol-relative URLs; discard mode; the parser settings are never widened. The server sanitizes every save and stores the sanitized HTML. If sanitizing removed anything beyond whitespace normalisation, the save is **rejected** with `422 unsupported_content`; nothing is silently altered. The stored column is the only thing the storefront renders, and the public page uses `v-html` only on that column.
- **Link policy:** a link may use `https`, `http`, `mailto` or `tel`; relative internal links and protocol-relative links are not allowed (they would break the `/en/` prefix or leave the site). One shared URL validator is used in three places: the editor's link dialog (inline error), the link extension's `isAllowedUri` option (the default is too permissive and accepts protocol-relative URLs and other protocols), and the server sanitizer's link rule. An anchor without a valid `href` is dropped, not rewritten to another element.
- **CSP rule:** because ADR-0025 hashes inline styles and forbids runtime style elements, **editor CSS is shipped by the app**. The editor is configured with `injectCSS: false` (no runtime `<style>` injection) and the small set of ProseMirror rules is part of the app's own stylesheet. A Playwright `securitypolicyviolation` listener on the admin About tab in the production build proves the editor raises no violation. No `nonce` is introduced.
- **Packages (described here, added by the build slice that needs them, not by the specs ticket):** `@tiptap/vue-3`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/extension-document`, `-paragraph`, `-text`, `-heading`, `-list`, `-link` and `@tiptap/extensions` (undo/redo), all on one `^3` version managed as one update group; `sanitize-html` with `@types/sanitize-html` as a dev dependency. The build slice must confirm that Nitro's `node-server` output traces `sanitize-html` correctly and update the lockfile in the same change (AGENTS.md: never import an undeclared package).
- **Security boundary and tests:** the server sanitizer is the trust boundary; the editor schema is a second layer and a UX convenience. One isolated unit test runs the sanitizer against an XSS corpus (scripts, event handlers, `javascript:` and `data:` links, protocol-relative and relative links, nested and malformed markup, `style`, `iframe`, `svg`, `xmp`, `textarea`, `noscript`, entity tricks, and ordinary editor output that must pass unchanged, including idempotence). `sanitize-html` and the Tiptap packages get an immediate update lane and `pnpm audit` in CI, because the sanitizer has a high rate of advisories.

## Alternatives considered

- **DOMPurify with `jsdom`:** the best-known sanitizer (named by ADR-0016), but it needs a DOM on the server and `jsdom` becomes part of the trusted base with a large dependency tree. Kept as the fallback if the owner insists on DOMPurify.
- **DOMPurify or the Tiptap server round trip with `happy-dom`:** rejected; DOMPurify itself warns that this shim is not considered safe.
- **A Markdown-subset textarea with `micromark`:** much smaller and safe by default, but it is not a rich-text editor, is a poor fit for non-technical staff typing Persian (Persian list digits are not Markdown markers) and would need a spec amendment. It still needs the server sanitizer.
- **Storing ProseMirror JSON and rendering it with an escaping serializer:** the safest design but changes the stored-HTML contract; not chosen.
- **Sanitizing silently instead of rejecting:** gives worse feedback and hides content changes; rejected by the owner.
- **A nonce or a relaxed `style-src` for the editor:** contradicts ADR-0025; rejected.

## Consequences

- Positive: one schema in the editor and a smaller allow-list on the server; no DOM in Nitro; no change to the hash-based CSP; the storefront ships no editor code; shared-cached About pages stay byte-identical.
- Negative / trade-offs: two new dependency families to keep updated quickly; the editor's CSS and the ProseMirror content styling are maintained by the app; the editor's accessibility (toolbar, labels, Persian IME behaviour) is built and tested by us because Tiptap is headless.
- Follow-ups: verify Nitro tracing and Node 24 in CI when the packages are added; a manual Persian keyboard test (ZWNJ, Persian digits, paste from Word) in the editor slice; the policy-page effort reuses this editor and sanitizer without a new ADR unless the allowed node set changes.
