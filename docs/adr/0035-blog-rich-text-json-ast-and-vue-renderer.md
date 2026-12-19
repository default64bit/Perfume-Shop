# ADR-0035: Blog rich-text storage as validated ProseMirror JSON AST with native Vue rendering

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Product owner (wayfinder map [Map: storefront blog and admin article manager (editorial SEO)](https://github.com/default64bit/Perfume-Shop/issues/473), tickets [#475](https://github.com/default64bit/Perfume-Shop/issues/475) and [#477](https://github.com/default64bit/Perfume-Shop/issues/477))
- **Supplements:** ADR-0028 (unchanged for About and Policy pages), ADR-0023, ADR-0025

## Context

ADR-0028 chose Tiptap 3 + `sanitize-html` storing HTML in `text` columns for About and Policy pages, where only `h2`, `h3`, `p`, `ul`, `ol`, `li`, and external `a` tags are permitted (no formatting marks, no images, no embeds, no internal links).

Blog **Articles** (`.specs/blog/spec.md`, `.specs/admin-blog/spec.md`) require richer editorial capabilities: `bold`, `italic`, `blockquote`, inline images backed by `admin-media` (`mediaObjectId` + `alt` + optional `caption`, staying private while draft, promoting to `public` on publish, and rendering via `@nuxt/image` `/_media`), locale-safe internal links to Perfumes and storefront pages, and live inline **Perfume cards** hydrated server-side with current prices, Promotions, and availability.

Research on branch `research/blog-editor-perfume-cards` (`docs/research/blog-editor-perfume-cards.md`, never merged) verified against the pinned packages (`@tiptap/*@3.32.0`, `sanitize-html@2.18.1`, `nuxt-security@2.6.0`) that extending ADR-0028's HTML pipeline to blog embeds would require custom HTML placeholder tags, an HTML parser (`htmlparser2`) to split blocks into Vue components anyway, and workarounds for `sanitize-html`'s attribute-order false positives, lack of parent-child grammar enforcement, and recurring security advisories. It also confirmed that `nuxt-security@2.6.0`'s default `xssValidator` rejects `POST` bodies containing HTML attributes or `<`/`>` text with a bare `400` before route handlers run.

## Decision

- **Keep ADR-0028 untouched for About and Policy pages.** This ADR applies strictly to Blog Articles.
- **Storage format (`jsonb`):** Store each locale's Article body (`body_fa`, `body_en`) as constrained **ProseMirror JSON** in PostgreSQL `jsonb`.
- **Server trust boundary (strict Zod AST validation):** Validate every saved Article body against a strict Zod AST schema (`shared/schemas/blog-body.ts`) covering exact allowed node types, nesting grammar, marks, attributes, URL rules, and per-locale caps (50,000 visible characters, 256 KiB JSON, 20 inline images, 10 unique inline Perfume cards). Reject any disallowed node, mark, attribute, nesting, or URL with **`422 unsupported_content`** — never silently rewrite invalid API payloads.
- **Allowed blog schema:**
  - Top-level `doc` (`content: "(block | articleBlock)+"`): `heading` (`level: 2 | 3`, **no marks allowed**), `paragraph`, `bulletList`, `orderedList` (`addAttributes() => ({})`, plain numbering), `blockquote` (`content: "paragraph+"` only — no nested lists, images, or cards), and two top-level-only atomic custom nodes: `articleImage` (`{ mediaObjectId, alt, caption? }`) and `perfumeCard` (`{ perfumeId }`).
  - Inline marks on paragraph/list/blockquote text: `bold`, `italic`, and discriminated `link` (`external` via unchanged `isAllowedLinkUrl`, `perfume` by `perfumeId`, `shop` by allowlisted locale-neutral public path validated raw and post-decode).
- **Native Vue storefront renderer (zero `v-html`):** Render stored JSON bodies via a recursive Vue component tree (`BlogBodyRenderer`) that groups adjacent text runs sharing an identical link mark into one `<a>`/`<NuxtLink>`, renders `articleImage` through `<figure>` + `<NuxtImg loading="lazy">` (`/_media`, filtering `media_objects.bucket = 'public'`), renders `perfume` links to the Perfume's current canonical slug (or plain text if archived/draft), and renders `perfumeCard` via live `perfumeCards()` data (omitting archived/draft Perfumes silently).
- **Tiptap 3 packages & CSP (ADR-0025):** Add only `@tiptap/extension-bold`, `@tiptap/extension-italic`, and `@tiptap/extension-blockquote` in one exact-peer lockstep version group with existing `@tiptap/*`; reuse `Gapcursor` and `Dropcursor` from installed `@tiptap/extensions`; do **not** install `@tiptap/extension-image` (use custom `Node.create` + `VueNodeViewRenderer` for `articleImage` and `perfumeCard`). Keep the editor client-only (zero Tiptap bytes in storefront bundles), keep `injectCSS: false`, set `dir` only on `editorProps.attributes` (never Tiptap's `textDirection`), and ship `.ProseMirror` / `.ProseMirror-gapcursor` / `.ProseMirror-selectednode` / `img.ProseMirror-separator` rules in `app/assets/css/tailwind.css` (omitting `font-variant-ligatures: none` to preserve Persian `Vazirmatn` ligatures).
- **Scoped `nuxt-security` rule:** Configure `"/api/v1/admin/blog/**": { security: { xssValidator: false } }` in `nuxt.config.ts` so benign `<`/`>` characters in ProseMirror JSON text are not blocked with a bare 400 before our strict Zod AST validator runs.
- **Reference integrity & media staging:** Extract `mediaObjectId`s and `perfumeId`s from the validated AST on every save into `blog_article_media` (`ON DELETE RESTRICT` on `media_object_id`) and `blog_article_perfumes` (`ON DELETE RESTRICT` on `perfume_id`). Promote any referenced `private` media whenever a published locale references it (checking `bucket === "private"`, not `!attached`, so media shared from a draft sibling locale always promotes).

## Alternatives considered

- **Sanitized HTML with custom tags (`<blog-image>`, `<blog-perfume-card>`) + `sanitize-html` + `htmlparser2`:** Would still require parsing HTML into an AST/block list to mount `<NuxtImg>` and `<BlogPerfumeCard>`, suffers from `sanitize-html` attribute-order false positives and lack of nesting grammar checks, retains `v-html` on prose segments, and widens exposure to `sanitize-html` advisories. Rejected.
- **Markdown with custom directives:** Poor fit for non-technical staff authoring Persian RTL content with inline image uploads and Perfume pickers. Rejected.
- **Storing public image URLs inside the body:** Forces rewriting stored bodies on publish-time bucket promotion and breaks environment portability when `mediaBaseUrl` changes. Rejected in favor of storing `mediaObjectId` UUIDs.

## Consequences

- **Positive:** Zero `v-html` on public blog pages; deterministic SSR/hydration with `<NuxtImg>` and live `<BlogPerfumeCard>`; canonical Perfume slugs on links with zero 301 hops and automatic plain-text fallback on archive; zero body rewriting on publish-time media promotion; About and Policy remain untouched under ADR-0028.
- **Negative / trade-offs:** Adds a custom `BlogBodyRenderer` component and Zod AST schema (~250 lines) alongside the existing HTML sanitizer for About/Policy; requires lockstep maintenance of three additional `@tiptap/extension-*` packages.
- **Verification required in build slices:** Unit XSS/grammar corpus against the Zod AST validator; Playwright `securitypolicyviolation` check on both `/admin/blog/**` and `/blog/**` production builds; bundle check verifying zero Tiptap bytes on storefront routes; manual Persian IME / ZWNJ / RTL keyboard test.
