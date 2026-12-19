# Blog rich-text editor, inline Perfume cards, links and media staging

Research for [Investigate Tiptap 3 inline images, internal links and custom Perfume-card node with sanitize-html and CSP](https://github.com/default64bit/Perfume-Shop/issues/475) (child of [map #473](https://github.com/default64bit/Perfume-Shop/issues/473)), 2026-12-19. Findings only — no application code or `package.json` changes were made.

**Planning recommendation.** Extend the installed Tiptap 3 stack with only three tiny MIT packages (`@tiptap/extension-bold`, `@tiptap/extension-italic`, `@tiptap/extension-blockquote`), reuse `Gapcursor`/`Dropcursor` already exported by `@tiptap/extensions`, and implement **both** inline images (`articleImage`) and inline Perfume cards (`perfumeCard`) as custom top-level atomic block nodes via `Node.create` + `VueNodeViewRenderer` (do **not** install `@tiptap/extension-image`). Store article bodies as **constrained ProseMirror JSON (`jsonb`)** validated by a strict server-side Zod AST schema (returning `422 unsupported_content` on any disallowed node, mark, attribute, nesting or URL) and rendered by a recursive Vue component tree with **zero `v-html`**, **zero `sanitize-html`** in the blog path, native `<NuxtImg>` `/_media` variants, and live `perfumeCards()` hydration — while keeping About and Policy pages unchanged under [ADR-0028](../adr/0028-rich-text-editor-and-sanitizer.md). Pair this with **typed internal links** (external URLs via unchanged `isAllowedLinkUrl`, perfume links by `perfumeId`, shop links by allowlisted locale-neutral path) and a `blog` media purpose with a `blog_article_media` FK join table promoted per published locale based on `bucket === "private"` (never `!attached`).

---

## Sources and verification scope

- **Primary code & installed packages inspected (read-only):** [`package.json`](../../package.json), [`pnpm-lock.yaml`](../../pnpm-lock.yaml), [`nuxt.config.ts`](../../nuxt.config.ts), [`ShopContentRichEditor.vue`](../../app/components/admin/ShopContentRichEditor.vue), [`ShopContentAboutTab.vue`](../../app/components/admin/ShopContentAboutTab.vue), [`tailwind.css`](../../app/assets/css/tailwind.css), [`sanitize-rich-text.ts`](../../server/utils/sanitize-rich-text.ts), [`rich-text-link.ts`](../../shared/utils/rich-text-link.ts), [`return-path.ts`](../../shared/utils/return-path.ts), [`locale-path.ts`](../../shared/utils/locale-path.ts), [`route-rules.ts`](../../shared/utils/route-rules.ts), [`media-image.ts`](../../shared/utils/media-image.ts), [`app/providers/media.ts`](../../app/providers/media.ts), [`server/routes/_media/[...key].ts`](../../server/routes/_media/%5B...key%5D.ts), [`server/plugins/csp.ts`](../../server/plugins/csp.ts), [`server/utils/csp.ts`](../../server/utils/csp.ts), [`admin-media.service.ts`](../../server/services/admin-media.service.ts), [`media.repository.ts`](../../server/repositories/media.repository.ts), [`media-gc.ts`](../../server/jobs/media-gc.ts), [`media-gc.service.ts`](../../server/services/media-gc.service.ts), [`media.post.ts`](../../server/api/v1/admin/media.post.ts), [`media/[id]/file.get.ts`](../../server/api/v1/admin/media/%5Bid%5D/file.get.ts), [`admin-products.service.ts`](../../server/services/admin-products.service.ts), [`admin-shop-content.service.ts`](../../server/services/admin-shop-content.service.ts), [`perfume-cards.ts`](../../server/services/perfume-cards.ts), [`45.perfume-redirect.ts`](../../server/middleware/45.perfume-redirect.ts), [`admin-upload.ts`](../../app/utils/admin-upload.ts), [`database-enums.ts`](../../shared/constants/database-enums.ts), [`.specs/admin-media/spec.md`](../../.specs/admin-media/spec.md), [ADR-0023](../adr/0023-rendering-shared-cached-seo-uncached-private.md), [ADR-0025](../adr/0025-csp-for-shared-cached-pages.md), [ADR-0028](../adr/0028-rich-text-editor-and-sanitizer.md), plus installed JS/TS dists of `@tiptap/core@3.32.0`, `@tiptap/vue-3@3.32.0`, `@tiptap/extensions@3.32.0`, `@tiptap/extension-list@3.32.0`, `@tiptap/extension-heading@3.32.0`, `@tiptap/extension-link@3.32.0`, `prosemirror-gapcursor@1.4.1`, `prosemirror-dropcursor@1.8.4`, `prosemirror-keymap@1.2.3`, `sanitize-html@2.18.1`, and `nuxt-security@2.6.0`.
- **External primary sources queried (2026-12-19):** Tiptap 3 docs ([Editor API][tiptap-editor], [Bold][tiptap-bold], [Italic][tiptap-italic], [Blockquote][tiptap-quote], [Image][tiptap-image], [Link][tiptap-link], [Vue Node Views][tiptap-vue-nv], [Gapcursor][tiptap-gap], [Dropcursor][tiptap-drop], [TrailingNode][tiptap-trailing], [Accessibility][tiptap-a11y]), [`sanitize-html` README][sanitize-readme], npm registry metadata via `pnpm view`, and GitHub Advisory Database via `gh api advisories`.
- **Live Node experiments run:** tested `nuxt-security@2.6.0`'s `FilterXSS` (`xssValidator`) against HTML and ProseMirror JSON `POST` bodies, and tested `sanitize-html@2.18.1` with custom block tags, attribute ordering, nested embeds and XSS payloads.
- **Not run in this research:** Nuxt build, Playwright CSP violation check, or browser Persian IME manual testing (must be verified in the implementation slices).

---

## 1. Tiptap 3 packages, custom nodes, CSP and RTL/Persian behavior

### 1.1 Exact package inventory & version lockstep

The repo currently locks ten `@tiptap/*` packages at `3.32.0` (`package.json` declares `"^3.32.0"`): `@tiptap/core`, `@tiptap/pm`, `@tiptap/vue-3`, `@tiptap/extension-document`, `@tiptap/extension-paragraph`, `@tiptap/extension-text`, `@tiptap/extension-heading`, `@tiptap/extension-list`, `@tiptap/extension-link`, and `@tiptap/extensions` ([`pnpm-lock.yaml`](../../pnpm-lock.yaml)). `prosemirror-view` is locked at `1.42.8` (already patched for `GHSA-c8x8-7fp4-3x9w`, paste XSS fixed in `1.42.3`).

| Capability | Package / source | Status | Verified metadata (`3.32.0` on npm) |
| --- | --- | --- | --- |
| Document, Paragraph, Text, Heading (H2/H3), BulletList, OrderedList, ListItem, Link | Existing `@tiptap/extension-*` | **Already installed** | MIT, `3.32.0` |
| Undo/Redo, **Gapcursor**, **Dropcursor**, **TrailingNode** | Existing `@tiptap/extensions` | **Already installed** (`dist/index.js` exports `Gapcursor`, `Dropcursor`, `TrailingNode`, `UndoRedo`) | MIT, `3.32.0` — **no extra package needed** |
| Bold (`<strong>`) | `@tiptap/extension-bold` | **Add** | MIT, 26.7 KB unpacked, peer `@tiptap/core: "3.32.0"` |
| Italic (`<em>`) | `@tiptap/extension-italic` | **Add** | MIT, 25.7 KB unpacked, peer `@tiptap/core: "3.32.0"` |
| Blockquote (`<blockquote>`) | `@tiptap/extension-blockquote` | **Add** | MIT, 40.3 KB unpacked, peers `@tiptap/core: "3.32.0"`, `@tiptap/pm: "3.32.0"` |
| Inline image (`mediaObjectId` + `alt`) | Custom `Node.create` + `VueNodeViewRenderer` (from `@tiptap/core` + `@tiptap/vue-3`) | **No new package** | Preferred over `@tiptap/extension-image` (66.4 KB unpacked); see §1.2 |
| Inline Perfume card (`perfumeId`) | Custom `Node.create` + `VueNodeViewRenderer` | **No new package** | Built on already-installed `@tiptap/core` + `@tiptap/vue-3` |

- **Exact-peer version trap (verified):** Every `@tiptap/extension-*@3.32.0` pins `"@tiptap/core": "3.32.0"` **exactly** (not a caret range). On 2026-12-19, npm `latest` for all `@tiptap/*` packages is `3.35.3` (published 2026-12-18). Running `pnpm add @tiptap/extension-bold` unconstrained would install `3.35.3` against locked `3.32.0` and trigger unmet peer warnings or duplicate ProseMirror instances. The build slice must either install `@3.32.0` explicitly (keeping `"^3.32.0"` in `package.json`) or bump all `@tiptap/*` packages in lockstep to the same `3.x.y` version (ADR-0028's single update group).
- **Still forbidden:** `@tiptap/starter-kit` (widens schema with code blocks, horizontal rules, hard breaks, strike, etc.) and `@tiptap/html` (its server entry constructs `new Window()` from `happy-dom`, which ADR-0028 rejects as a production dependency).

### 1.2 Custom atomic block nodes: why custom `articleImage` beats `@tiptap/extension-image`, and how `perfumeCard` works

**Why a custom `articleImage` node is strictly better than `@tiptap/extension-image`:**
1. `@tiptap/extension-image` parses any pasted `<img src="...">` ([Tiptap Image docs][tiptap-image]), including external URLs (`https://third-party.example/img.jpg`) that violate ADR-0025's `img-src 'self' data: blob: <mediaOrigin>` CSP and bypass the shop's upload/EXIF-strip pipeline ([`.specs/admin-media/spec.md`](../../.specs/admin-media/spec.md)).
2. `@tiptap/extension-image` persists a concrete `src` URL. In this shop, a draft image's URL is `/api/v1/admin/media/<id>/file` (private bucket) while a published image's URL is `<mediaBaseUrl>/images/<uuid>.<ext>` (transformed by `<NuxtImg>` to `/_media/images/<uuid>.<ext>?...`). Storing `src` would require rewriting the article body on publish and would hardcode `NUXT_PUBLIC_MEDIA_BASE_URL` into persisted content.
3. A custom atomic node storing **only** `{ mediaObjectId: string (uuid), alt: string }`:
   - Drops any pasted raw `<img>` automatically via the ProseMirror schema.
   - Requires **zero body mutation** when the article locale publishes (`media_objects` flips from `private` to `public` in place).
   - Resolves the editor preview URL from a reactive media lookup map (`{ [mediaObjectId]: { previewUrl, width, height } }`) populated from the admin article response plus newly uploaded files from `adminUploader.upload(file, "blog", ...)`.
   - Renders inline alt-text editing (or an edit dialog), validation state when `alt` is blank, drag handle, and remove button inside a Vue NodeView.

**Schema nesting guardrails (verified in `@tiptap/extension-list@3.32.0` and `@tiptap/extension-blockquote`):**
- Default `Document` has `content: "block+"`, `ListItem` has `content: "paragraph block*"`, and `Blockquote` has `content: "block+"`.
- If `articleImage` and `perfumeCard` are placed in `group: "block"`, ProseMirror permits nesting images and Perfume cards **inside `<li>` and `<blockquote>`**, and default `Blockquote` permits nested `<blockquote><blockquote>...</blockquote></blockquote>` and headings inside quotes.
- **Required schema narrowing:**
  1. Put `articleImage` and `perfumeCard` in a separate group (`group: "articleBlock"`, `atom: true`, `selectable: true`, `draggable: true`) and configure `Document.extend({ content: "(block | articleBlock)+" })`. Both embeds become **top-level document children only**.
  2. Configure `Blockquote.extend({ content: "paragraph+" })` (paragraphs only, no nested quotes/headings/embeds).
  3. Configure `OrderedList.extend({ addAttributes() { return {}; } })` — verified in `@tiptap/extension-list@3.32.0/dist/index.js`, default `OrderedList` parses `start` and `type` (even reading inline `style="list-style-type:..."`!) and emits `attrs: { start: 1, type: null }` in `getJSON()`. Clearing its attributes keeps the schema clean and prevents pasted `<ol type="a" start="5">` noise.
  4. Configure `Heading.configure({ levels: [2, 3] })` (consider `marks: ""` or `marks: "italic"` on headings if editorial policy forbids bold/links inside `<h2>`/`<h3>`).

**`VueNodeViewRenderer` behavior (verified in `@tiptap/vue-3@3.32.0` and `@tiptap/core@3.32.0`):**
- `EditorContent` copies `instance.appContext` and `instance.provides` onto `editor.appContext` before calling `editor.createNodeViews()`, and `VueRenderer` attaches `vNode.appContext = this.editor.appContext`. Consequently, `useI18n()`, Vue Query, and parent `provide()` (e.g., passing the article's media-preview map and perfume-summary lookup map down to NodeViews) work natively inside both `ArticleImageNodeView.vue` and `PerfumeCardNodeView.vue`.
- `VueNodeView.dom` enforces that the component's root element is `<NodeViewWrapper>` (`data-node-view-wrapper`).
- `NodeView.stopEvent(event)` in `@tiptap/core@3.32.0` automatically returns `true` for events whose target is `INPUT`, `BUTTON`, `SELECT`, or `TEXTAREA` inside the NodeView (except drag/drop events), so interactive controls inside the card (e.g., "Edit alt", "Change perfume", "Remove", or an inline alt `<Input>`) work without ProseMirror hijacking clicks or keystrokes; clicking the non-interactive card body selects the node (`ProseMirror-selectednode`), and marking a grip button with `data-drag-handle` enables native ProseMirror drag reordering with `Dropcursor`.

### 1.3 Bundle isolation (admin client-only)

- Follow [`ShopContentAboutTab.vue`](../../app/components/admin/ShopContentAboutTab.vue#L23) exactly: load the blog rich editor via `defineAsyncComponent(() => import("~/components/admin/BlogRichEditor.vue"))` inside `<ClientOnly>` with a `<Skeleton>` fallback. Never reference the editor by auto-imported template tag without `defineAsyncComponent` (or `<Lazy...>`) and never instantiate `new Editor()` during SSR.
- Keep `shared/schemas/blog-body.ts` (Zod schemas + TypeScript AST types) **100% free of `@tiptap/*` imports**. Storefront article pages (`app/pages/blog/**`) import only the shared types and a lightweight Vue renderer component, shipping **0 bytes** of Tiptap/ProseMirror to shoppers.
- Optionally add a build-output check modeled on [`scripts/perf/check-chart-chunk.ts`](../../scripts/perf/check-chart-chunk.ts) asserting that no storefront/entry chunk contains `ProseMirror`.

### 1.4 CSP compliance under ADR-0025 (`injectCSS: false`)

Verified against `@tiptap/core@3.32.0`, `@tiptap/vue-3@3.32.0`, `@tiptap/extensions@3.32.0`, `prosemirror-gapcursor@1.4.1`, `prosemirror-dropcursor@1.8.4`, and [`server/utils/csp.ts`](../../server/utils/csp.ts):
- Only `@tiptap/core` calls `createStyleTag()` (`<style data-tiptap-style>`), which is completely disabled by `injectCSS: false`.
- `@tiptap/vue-3` (`NodeViewWrapper` sets `style: { whiteSpace: "normal" }`) and `prosemirror-dropcursor` (sets `.style.cssText`, `backgroundColor`, `left/top/width/height`) write **inline `style` attributes only** — explicitly permitted by ADR-0025's `style-src-attr 'unsafe-inline'` ([`server/utils/csp.ts`](../../server/utils/csp.ts#L127)). Neither creates `<style>` elements.
- **`img-src` needs no change:** [`server/utils/csp.ts`](../../server/utils/csp.ts#L114) already allows `img-src 'self' data: blob: <mediaOrigin>`, covering both `/api/v1/admin/media/:id/file` (`'self'`) and promoted `<mediaOrigin>` previews inside the editor.
- **Missing CSS gap discovered in [`app/assets/css/tailwind.css`](../../app/assets/css/tailwind.css):** `ShopContentRichEditor.vue` sets `injectCSS: false`, and `tailwind.css` currently ships **no `.ProseMirror` structural rules**. That worked for About only because About has no atomic `contenteditable="false"` nodes and no `Gapcursor`. Adding `articleImage`, `perfumeCard`, and `Gapcursor` requires adding the minimal ProseMirror structural rules to `app/assets/css/tailwind.css` (same-origin `'self'`):
  - `.ProseMirror { position: relative; }`
  - `.ProseMirror [contenteditable="false"] { white-space: normal; }`
  - `img.ProseMirror-separator { display: inline !important; border: none !important; margin: 0 !important; width: 0 !important; height: 0 !important; }`
  - `.ProseMirror-hideselection *::selection { background: transparent; }` and `.ProseMirror-hideselection * { caret-color: transparent; }`
  - `.ProseMirror-gapcursor` + `.ProseMirror-focused .ProseMirror-gapcursor { display: block; }` + `.ProseMirror-gapcursor::after` using **`border-top: 1px solid currentColor`** (instead of Tiptap's hardcoded `black`, so it works in admin dark mode) and **`inset-inline-start: 0`** (for RTL/LTR alignment), respecting `@media (prefers-reduced-motion: reduce)`.
  - `.ProseMirror-selectednode` ring styling using shadcn `--ring` token so keyboard/click selection of an atomic image or Perfume card is clearly visible.
  - Deliberately **omit** `@tiptap/core`'s `font-variant-ligatures: none; font-feature-settings: "liga" 0` so Persian (`Vazirmatn`) ligatures stay intact.
- Add a production-build Playwright `securitypolicyviolation` test (matching [`tests/e2e/csp.spec.ts`](../../tests/e2e/csp.spec.ts)) covering the admin blog editor with both custom NodeViews mounted and dragged.

### 1.5 RTL, Persian keyboard/IME and cursor caveats

1. **Do NOT use Tiptap's `textDirection` editor option (verified trap):** In `@tiptap/core@3.32.0/dist/index.js`, setting `new Editor({ textDirection: "rtl" })` activates the built-in `TextDirection` extension, which attaches a global `dir` attribute to **every non-text node** and emits `<p dir="rtl">` in `getHTML()` and `attrs: { dir: "rtl" }` in `getJSON()`. That breaks strict HTML allow-lists and strict JSON schemas. Follow [`ShopContentRichEditor.vue`](../../app/components/admin/ShopContentRichEditor.vue#L31-L39): leave `textDirection` unset and set `dir: props.dir` on `editorProps.attributes` only. Inside Vue NodeViews, inherit `dir` from the editor container (and wrap technical LTR strings like slugs/URLs in `dir="ltr"` / `<bdi>`).
2. **`prosemirror-gapcursor@1.4.1` RTL & IME behavior (verified in dist source):**
   - **Good:** `beforeinput` explicitly handles `event.inputType === "insertCompositionText"` on a `GapCursor` by wrapping into a paragraph, so Persian/mobile IME typing right before or after an atomic block node works cleanly.
   - **Caveat:** `arrow("horiz", -1)` (`ArrowLeft`) and `arrow("horiz", 1)` (`ArrowRight`) pass fixed logical directions `-1` / `+1` without inverting for `dir="rtl"`. Vertical `ArrowUp` / `ArrowDown` work cleanly across top-level atomic blocks. Providing an explicit keyboard-accessible "Insert paragraph below" / "Move up" / "Move down" action on atomic NodeViews avoids relying on horizontal arrow traversal in RTL.
3. **`TrailingNode` dirty-state hazard (verified in `@tiptap/extensions@3.32.0`):** `TrailingNode` runs an `appendTransaction` whenever a transaction leaves a non-paragraph node last. Calling `editor.commands.setContent(doc, { emitUpdate: false })` on a loaded article ending in a `perfumeCard` or `articleImage` will append an empty `{ type: "paragraph" }` unless the transaction carries `skipTrailingNode` meta or the editor normalizes trailing empty paragraphs — otherwise the form immediately appears dirty on load. Prefer `Gapcursor` + `Dropcursor` without `TrailingNode` (or explicitly handle `skipTrailingNode` / trailing-empty-paragraph normalization).
4. **Persian keyboard shortcuts & ZWNJ (verified in `prosemirror-keymap@1.2.3`):** When `Ctrl`/`Meta` is pressed on a Persian layout (`event.key` is a single Persian letter like `ذ`, `ه`, `ظ`), `prosemirror-keymap` falls back to `w3cKeyname.base[event.keyCode]` (except Windows `Ctrl+Alt`/AltGr), so `Mod-b`, `Mod-i`, `Shift-Mod-b`, and `Mod-z` still fire. ZWNJ (`\u200C`) is outside the repo's `CONTROL` regex (`[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]`, [`admin-shop-content.ts`](../../shared/schemas/admin-shop-content.ts#L25)) and is preserved untouched. Manual browser verification of Persian IME composition, ZWNJ backspace, mixed bidi, and Word/Google Docs paste remains required in the editor build slice.

---

## 2. Storage and rendering representations (Option A vs Option B)

### 2.1 Critical surprise affecting BOTH options: `nuxt-security` `xssValidator`

Verified directly in `nuxt-security@2.6.0` (`dist/defaultConfig.mjs` and `dist/runtime/server/middleware/xssValidator.js`) and tested live with its bundled `xss` (`FilterXSS`):
- `nuxt-security` enables `xssValidator` globally on **`methods: ["GET", "POST"]`** (only `/api/v1/admin/media` and `/api/v1/admin/catalog-import/**` disable it in [`nuxt.config.ts`](../../nuxt.config.ts#L93-L101)).
- [`server/api/v1/admin/shop-content/about.put.ts`](../../server/api/v1/admin/shop-content/about.put.ts) avoided `xssValidator` **solely because it uses `PUT`**.
- On any **`POST`** route (such as `POST /api/v1/admin/blog/articles`), `xssValidator` runs `FilterXSS` over `JSON.stringify(body)` and throws a bare **`400 Bad Request`** whenever the output differs from the input:
  - **Option A (HTML):** Rejected on EVERY link (`<a href=\"https://...\">` becomes `<a href>` because of JSON-escaped quotes!), EVERY `<figure data-media-id=\"...\">` (data attribute stripped), and EVERY `<blog-perfume-card>` (escaped to `&lt;blog-perfume-card...`).
  - **Option B (JSON):** Rejected on ANY plain text node containing `<` or `>` (e.g., `"5 < 6 & 7 > 3"` becomes `"5 &lt; 6 & 7 &gt; 3"`).
- **Mandatory requirement under BOTH options:** add `"/api/v1/admin/blog/**": { security: { xssValidator: false } }` to [`nuxt.config.ts`](../../nuxt.config.ts) route rules so the blog service's own trust boundary validates every payload and returns structured `422 unsupported_content` / `400 validation_failed` errors.

### 2.2 Detailed comparison: Option A (Sanitized HTML) vs Option B (Validated ProseMirror JSON)

| Dimension | Option A: Sanitized HTML (`text`) + server block splitter + partial `v-html` | Option B: Constrained ProseMirror JSON (`jsonb`) + Zod AST + recursive Vue renderer |
| --- | --- | --- |
| **XSS boundary & advisory surface** | Depends on `sanitize-html` (`htmlparser2`) + `v-html` for prose segments. `sanitize-html` had **9 GHSAs in 2026** (including critical `GHSA-rpr9-rxv7-x643` and medium `GHSA-c9rx-x947-fp3h`; all 9 patched in `2.18.1`, `latest` is `2.19.0`). Any future parser/mXSS bypass affects stored HTML. | **Zero `v-html`**, **zero HTML parser** on save or render. Every text node renders via Vue text interpolation (`{{ run.text }}`, auto-escaped in SSR and client). Unknown node/mark/attr types cannot enter the DB or the Vue renderer. |
| **Strict `422 unsupported_content` rejection** | **Fragile (verified live on `sanitize-html@2.18.1`):** (1) `comparable()` string diff false-positives on attribute order (`data-alt` before `data-media-id` yields `changed: true`); (2) `sanitize-html` performs **no grammar check** — it passes `<p><blog-perfume-card ...></blog-perfume-card></p>` and `<blockquote><blog-perfume-card ...></blog-perfume-card></blockquote>` unchanged (`same: true`)! Enforcing top-level embeds and attribute order requires adding a second `htmlparser2` AST pass (and declaring `htmlparser2` in `package.json`, since AGENTS.md forbids importing undeclared transitive deps). | **Exact and grammar-complete:** one `z.discriminatedUnion("type", [...])` with `.strict()` on every node/mark object rejects any unknown node, mark, extra attribute, invalid nesting (`perfumeCard` inside `blockquote`/`li`, `h1`/`h4`), nesting depth > 6, invalid UUID, empty `text`, or invalid link target with `422 unsupported_content`, while blank/oversized bodies return `400 validation_failed`. Zero entity/attribute-order normalization hacks. |
| **SSR + Nitro `swr` hydration safety** | Raw `v-html` **cannot** render `<NuxtImg>` or `<BlogPerfumeCard>`. Parsing HTML on the client with `DOMParser` breaks SSR (no DOM in Nitro). To stay SSR + `swr` hydration-safe, the server must **still parse the stored HTML into a typed block array** (`html \| image \| perfumeCard`) on read — and if an embed was ever wrapped in `<p>`, splitting produces broken HTML and Vue hydration mismatches. | **Native SSR + client parity:** the public API returns `{ body, media, perfumes, linkedPerfumes }` from one SSR-prefetched Vue Query response (identical to [`about.vue`](../../app/pages/about.vue) and [`perfume/[slug].vue`](../../app/pages/perfume/%5Bslug%5D.vue)). Server and client render byte-identical Vue VNodes with zero hydration mismatch and zero client-side parsing. |
| **Live Perfume cards & `<NuxtImg>` `/_media`** | Works once the server splits HTML into blocks and hydrates sidecar `media` and `perfumes` maps. | Works directly: `articleImage` renders `<NuxtImg :src="media[id].url" :alt="node.attrs.alt" :width="media[id].width" :height="media[id].height" sizes="..." loading="lazy" decoding="async" />` (routing through [`app/providers/media.ts`](../../app/providers/media.ts) -> `/_media/<key>?w=...&f=webp&q=75`, intrinsic dimensions = CLS 0). `perfumeCard` renders `<BlogPerfumeCard :perfume="perfumes[id]" />` hydrated via existing [`perfumeCards()`](../../server/services/perfume-cards.ts) (`fromPriceToman`, `listFromPriceToman`, `promotionPercentage`, `unavailable`, current `slug`); archived/unpublished perfumes are cleanly omitted. |
| **`swr: 60` cache freshness** | Same 60 s Nitro `swr` (`SEO_SWR_SECONDS = 60` in [`route-rules.ts`](../../shared/utils/route-rules.ts)) and `PUBLIC_API_CACHE_CONTROL` (`s-maxage=60, stale-while-revalidate=300`), matching `/perfume/[slug]`. | Same 60 s Nitro `swr` and `PUBLIC_API_CACHE_CONTROL`. Perfume card prices, availability and promotions stay as fresh as `/perfume/[slug]` with full SSR crawlability (`Googlebot`, `OAI-SearchBot`) and zero per-card client fetches. |
| **Extracting `mediaObjectId`s & `perfumeId`s for PG & `media-gc`** | Requires parsing HTML with `htmlparser2` (do **not** collect inside `sanitize-html`'s `transformTags`, which fires *before* `exclusiveFilter` drops invalid nodes). Still needs relational join tables (`blog_article_media`, `blog_article_perfumes`) for `ON DELETE RESTRICT` FKs. | ~15-line pure recursive TypeScript walk over the already Zod-validated JSON tree (zero parser/regex), written into the same relational join tables (`blog_article_media`, `blog_article_perfumes`) in the save transaction. Plain text extraction (`wordCount`, meta description fallback) also separates blocks with spaces cleanly (fixing `sanitize-html`'s `"<h2>A</h2><p>b</p>" -> "Ab"` concatenation). |
| **Consistency with ADR-0028** | Reuses `sanitize-html`, but requires a separate widened sanitizer profile (never widening About/Policy's allow-list) plus a new HTML block splitter. | [ADR-0028](../adr/0028-rich-text-editor-and-sanitizer.md) explicitly noted: *"Storing ProseMirror JSON and rendering it with an escaping serializer: the safest design but changes the stored-HTML contract; not chosen"* (because `shop_about` already had `body_html_*` columns and no Vue embeds). Blog introduces brand-new tables and map #473 explicitly anticipates amending ADR-0028 or adding a companion ADR while leaving About/Policy untouched. |
| **Downsides / trade-offs** | Keeps `sanitize-html` + `v-html` + HTML-to-block parser + fragile string diffing. | Adds a second rich-text contract alongside About/Policy; ~1.8–2.5x raw JSON byte size vs HTML (negligible at article scale; PostgreSQL `jsonb` TOAST-compresses it); inline renderer must group adjacent link marks (see §2.3). |

### 2.3 Verdict & Option B implementation guardrails

**Recommendation: Option B (constrained ProseMirror JSON in `jsonb` + strict Zod schema + recursive Vue component renderer).** Even Option A has to parse HTML into a typed block array on the server to render `<NuxtImg>` and `<BlogPerfumeCard>` safely under SSR + `swr`; Option B eliminates the HTML parser, `sanitize-html`, `v-html`, and `comparable()` fragility altogether while matching Tiptap 3's native `editor.getJSON()` / `setContent(json)` format with zero adapter overhead.

**Two concrete Option B engineering guardrails:**
1. **Group adjacent link marks in the inline renderer (accessibility / SEO):** ProseMirror stores marks per text leaf, so a link whose second word is bold serializes as two sibling `text` nodes both carrying the same `link` mark. A naive renderer emits two separate `<a>` tags (two keyboard Tab stops, broken screen-reader link announcements). A ~20-line pure helper `groupInlineRuns(nodes)` must merge contiguous `text` nodes with identical link targets into a **single** `<a>` / `<NuxtLink>` wrapper containing the inner `<strong>`/`<em>` spans (fixed nesting order: link -> `<strong>` -> `<em>`).
2. **Bound document complexity in Zod:** Enforce max total serialized size / character count, max node count (e.g., 500–1,000 nodes), max list nesting depth (e.g., 4–6), max inline images and Perfume cards per locale (exact editorial caps to be settled in the admin-blog grilling ticket), non-empty `text` (`min(1)` matching ProseMirror's own rule), and non-blank `alt` (1–150 chars, matching `ABOUT_ALT_MAX`) on every `articleImage`.

*(Fallback: if the owner prefers HTML storage for consistency with About, Option A is viable ONLY by declaring `htmlparser2` in `package.json`, running a structural AST validator on save that enforces top-level embeds and extracts IDs, and emitting a pre-split block array from the public API — never rendering custom tags via raw `v-html` or client-side `DOMParser`.)*

---

## 3. Internal links & locale prefixes

The storefront uses `@nuxtjs/i18n` with `strategy: "prefix_except_default"` ([`nuxt.config.ts`](../../nuxt.config.ts#L253-L269)): Persian (`fa`) is unprefixed (`/shop`, `/perfume/<slug>`, `/blog/<slug>`) and English (`en`) is prefixed (`/en/shop`, `/en/perfume/<slug>`, `/en/blog/<slug>`). [`localizedPath(path, locale)`](../../shared/utils/locale-path.ts) is the canonical prefixer.

ADR-0028's [`isAllowedLinkUrl`](../../shared/utils/rich-text-link.ts) intentionally accepts only absolute `https:`, `http:` (with host), `mailto:`, and `tel:` — rejecting relative paths and protocol-relative `//` URLs — and applies `rel="noopener noreferrer"` on external anchors.

### Comparison of internal-link representations

| Approach | Stored shape | Locale handling (`fa` vs `en`) | Security vs ADR-0028 `isAllowedLinkUrl` | Perfume slug rename / archive resilience | Verdict |
| --- | --- | --- | --- | --- | --- |
| **1. Typed internal links** (discriminated link mark) | External: `{ kind: "external", href }`<br>Perfume: `{ kind: "perfume", perfumeId }`<br>Shop page: `{ kind: "shop", path }` | External: `<a :href="href" rel="noopener noreferrer">`<br>Perfume: `<NuxtLink :to="routes.perfume(currentSlug)">`<br>Shop: `<NuxtLink :to="localizedPath(path, lang)">` | **`isAllowedLinkUrl` untouched** for external links. `perfumeId` is a UUID verified against `perfumes`. `path` is validated against a strict public-route allowlist (see rules below). Zero scheme-parser weakening. | **Best:** always renders the perfume's **current canonical slug** (zero 301 redirect hop!). If a perfume is archived/unpublished, omits the link wrapper and renders plain text (zero 404 link!). Environment-portable. | **Recommended (pairs natively with Option B)** |
| **2. Constrained locale-neutral relative shop paths** | Single `href` string: either `isAllowedLinkUrl(href)` OR a canonical unprefixed public path (`/shop`, `/perfume/<slug>`, `/blog/<slug>`, `/about`, `/contact`, `/policies/<key>`) | Renderer detects leading `/` and renders `<NuxtLink :to="localizedPath(href, lang)">` (external keeps `<a rel="noopener noreferrer">`) | Keeps `isAllowedLinkUrl` untouched for About/Policy; blog uses `isAllowedBlogLinkUrl` which checks `isAllowedLinkUrl` OR `isAllowedInternalShopPath`. Must reject `//`, `\`, encoded `%2f`/`%5c`, control chars, `/en/...`, and non-public routes. | Renamed perfume slugs still work via [`server/middleware/45.perfume-redirect.ts`](../../server/middleware/45.perfume-redirect.ts) (permanent 301), though with one redirect hop; archived perfume or typo yields a 404 link. Environment-portable. | **Viable simpler fallback** (works in Option A or B) |
| **3. Absolute same-origin URLs** (`https://peyda.ir/perfume/...`) | Standard `https://` URL | Relies on admin remembering `/en/` on English links and no prefix on Persian links | Zero change to `isAllowedLinkUrl` | **Fails staging/local/domain portability**; easy to leak Persian links into English articles; forces full page reloads instead of `<NuxtLink>` unless intercepted; stale slugs/404s. | **Reject** |

**Strict validation rules for `isAllowedInternalShopPath(path)` (needed for shop-page links in Approach 1, or all internal links in Approach 2):**
1. Follow [`sanitizeReturnPath`](../../shared/utils/return-path.ts): must start with a single `/`; reject whitespace, control chars, `//`, `\`, and `..` **both raw and after one `decodeURIComponent` pass** (fail closed if `decodeURIComponent` throws).
2. Reject any `/en` or `/en/...` prefix (stored internal paths are always locale-neutral; the renderer applies `localizedPath(path, activeLocale)`).
3. Allow **only** explicitly public storefront paths:
   - `/`, `/shop` (optionally with validated shop filter query params if editorial wants filtered-catalog links, e.g., `?brand=<uuid>`, `?gender=women|men`, `?note=<uuid>`), `/about`, `/contact`, `/blog`, `/blog/<slug>`, `/perfume/<slug>` (if Approach 2), `/policies/<POLICY_PAGE_KEYS>`.
   - Explicitly reject `/admin`, `/api`, `/_media`, `/sign-in`, `/cart`, `/checkout`, `/profile`.
4. **Link `rel` & SPA navigation policy:**
   - External links (`https`/`http`/`mailto`/`tel`): keep ADR-0028's exact `rel="noopener noreferrer"` and `target: null`.
   - Internal links (Perfume & Shop): render via `<NuxtLink>` with **no** `rel="noopener noreferrer"` (same-origin SPA navigation, full SEO crawlability via standard `<a href>` in SSR HTML).
   - Keep [`shared/utils/rich-text-link.ts`](../../shared/utils/rich-text-link.ts) (`isAllowedLinkUrl`) unchanged so About and Policy pages keep their exact ADR-0028 contract.

*(Editorial UX note for Approach 1: the blog editor's Link dialog offers three clean tabs/modes — **Perfume** autocomplete picker, **Shop page** selector/path, and **External URL** — and if an admin pastes a same-origin URL into the External URL input, the dialog can optionally warn or offer to convert it to a locale-safe internal link.)*

---

## 4. Media staging, draft preview and `media-gc`

Tracing [`admin-media.service.ts`](../../server/services/admin-media.service.ts), [`media.repository.ts`](../../server/repositories/media.repository.ts), [`media.post.ts`](../../server/api/v1/admin/media.post.ts), [`media/[id]/file.get.ts`](../../server/api/v1/admin/media/%5Bid%5D/file.get.ts), [`admin-products.service.ts`](../../server/services/admin-products.service.ts), and [`media-gc.ts`](../../server/jobs/media-gc.ts) identifies every concrete change required for blog media:

### 4.1 Exact file-level changes required

| Layer / File | Exact change needed |
| --- | --- |
| [`shared/constants/database-enums.ts`](../../shared/constants/database-enums.ts) & [`server/database/schema/enums.ts`](../../server/database/schema/enums.ts) + reviewed migration | Add `"blog"` to `MEDIA_PURPOSES` (`ALTER TYPE media_purpose ADD VALUE 'blog'`). |
| [`app/utils/admin-upload.ts`](../../app/utils/admin-upload.ts#L12) | Add `"blog"` to `MediaPurpose` (better: import `(typeof MEDIA_PURPOSES)[number]` from `~~/shared/constants/database-enums` so client and server enums cannot drift). Reuse `adminUploader.upload(file, "blog", ...)` directly inside the Tiptap inline image upload flow and cover `AdminImageField`. |
| [`server/api/v1/admin/media.post.ts`](../../server/api/v1/admin/media.post.ts#L13) | Add `blog: "<blog-permission>"` to `PURPOSE_PERMISSION` (exact permission key settled by admin-blog grilling, e.g., `manage-blog`). Rate limit (30/min), 10 MiB streaming cap, CSRF binary allowlist, and magic-byte sniffing work unchanged. |
| [`server/utils/image-processing.ts`](../../server/utils/image-processing.ts) | **No change needed:** keep the default `OUTPUT_LONGEST_SIDE = 2400` px cap for `blog` (only `about` uses `1200` px for its 384 CSS px hero). Wide landscape blog covers and inline photos benefit from 2400 px source resolution, resized on demand by `/_media` into WebP variants. |
| [`server/api/v1/admin/media/[id]/file.get.ts`](../../server/api/v1/admin/media/%5Bid%5D/file.get.ts#L7) | Add the blog view/manage permission(s) to `requireAnyPermission(...)` so blog admins can preview staged/draft cover and inline images inside the editor. *(Side observation: `manage-discounts` for `promotion` is currently absent from this list too.)* |
| New blog Drizzle schema (e.g., `server/database/schema/blog.ts`) | 1. **Cover image FK(s):** `cover_media_object_id uuid REFERENCES media_objects(id) ON DELETE RESTRICT` (on the article or per-locale row, depending on whether cover is shared or per-locale).<br>2. **Inline media join table `blog_article_media`:** columns `(article_id uuid NOT NULL REFERENCES blog_articles(id) ON DELETE CASCADE, locale locale NOT NULL, media_object_id uuid NOT NULL REFERENCES media_objects(id) ON DELETE RESTRICT)` with PK `(article_id, locale, media_object_id)` and index on `(media_object_id)` for fast `findMediaOwners` / `media-gc` lookups. |
| [`server/repositories/media.repository.ts`](../../server/repositories/media.repository.ts) | 1. Add `"blog"` to `MediaPurpose` (or import from `shared/constants/database-enums.ts`).<br>2. Add `"blog-article"` to `MediaOwner` union (`{ kind: "blog-article"; id: string }`).<br>3. Extend `findMediaOwners(db, mediaId)` to query **both** the cover image column(s) and `blog_article_media`, returning `{ kind: "blog-article", id: row.articleId }`.<br>4. Extend the `unreferenced()` SQL predicate with `AND NOT EXISTS (SELECT 1 FROM blog_articles WHERE cover_media_object_id = media_objects.id)` and `AND NOT EXISTS (SELECT 1 FROM blog_article_media WHERE media_object_id = media_objects.id)`. |
| [`server/services/admin-media.service.ts`](../../server/services/admin-media.service.ts#L98-L102) | `resolveStagedMedia` already works out of the box once `findMediaOwners` returns `{ kind: "blog-article", id: articleId }`: `owners.every((owner) => owner.kind === target.kind && owner.id === target.id)` permits reusing the same media object across `fa`, `en`, and cover of the **same** article (and lets a second admin re-save it), while rejecting cross-article or cross-purpose attachment with `422 media_invalid`. |
| [`server/jobs/media-gc.ts`](../../server/jobs/media-gc.ts) & [`server/services/media-gc.service.ts`](../../server/services/media-gc.service.ts) | **No code changes needed:** `collectGarbage` delegates completely to `media.repository.ts`'s `findUnreferencedMedia` and `deleteMediaIfUnreferenced` (which already catches PG FK error `23503`/`23001` as a concurrency backstop). Add integration tests in `tests/integration/media-gc.test.ts` covering blog cover + inline draft/published/removed images. |

### 4.2 Promotion lifecycle for independent bilingual publishing (critical edge case)

Because Persian and English versions of one Article publish independently (map #473), blog promotion has one subtle edge case that [`admin-products.service.ts`](../../server/services/admin-products.service.ts#L253) does **not** face:

- **Bug to avoid:** `admin-products.service.ts` promotes on save when `!media.attached && record.status === "published"`. On a bilingual article, suppose image `M` is already attached to the **draft** `en` body (`attached: true, bucket: "private"`), and an admin subsequently adds `M` to the **already-published** `fa` body. Checking `!media.attached` would skip promotion and leave a published article pointing at a `private` object!
- **Correct invariant:** Promote whenever **`media.bucket === "private"`** AND the media object is referenced by any currently-published locale:
  1. **On article save (in one transaction):**
     - Extract distinct `mediaObjectId`s from `bodyFa` and `bodyEn` (plus cover).
     - Validate every referenced ID via `resolveStagedMedia(tx, { mediaObjectId, purpose: "blog", actorUserId, owner: { kind: "blog-article", id: articleId } })`.
     - Replace `blog_article_media` rows per locale.
     - For every media referenced by a **published** locale (and the cover if shared and at least one locale is published), if `media.bucket === "private"`, call `promoteStagedMedia(tx, storage, media)` and collect the `Promotion`.
     - After transaction commit, call `discardStagingCopy(storage, promotion)` for every promoted object.
  2. **On `publishLocale(articleId, locale)` (in one transaction):**
     - Load cover (if set) + all `blog_article_media` rows for `(articleId, locale)`.
     - For every row where `bucket === "private"`, call `promoteStagedMedia(tx, storage, ...)` and discard staging copies after commit.
     - Inline images referenced **only** by the sibling draft locale remain `bucket = "private"` and cannot be accessed publicly.
  3. **On unpublish / archive (if supported):** Per [`.specs/admin-media/spec.md`](../../.specs/admin-media/spec.md), **a promoted object is never demoted**.
  4. **Admin vs public URL resolution:**
     - Admin article API returns `bucket === "public" ? publicMediaUrl(mediaBaseUrl, objectKey) : previewUrlOf(mediaObjectId)` per attached `mediaObjectId` (same rule as [`admin-products.service.ts`](../../server/services/admin-products.service.ts#L28)).
     - Public article API queries attached media **filtering `bucket = 'public'`** (defense in depth: never leaks a private staging key even if a bug skipped promotion).
  5. **Cleanup (`media-gc`):**
     - Abandoned upload (never saved in any article): stays unreferenced in `private`, deleted by `just media-gc` after 24 h.
     - Saved draft inline/cover image: referenced by `blog_article_media` / cover FK (`ON DELETE RESTRICT`), protected indefinitely even while `bucket = 'private'` (identical to draft `perfume_images` in [`tests/integration/media-gc.test.ts`](../../tests/integration/media-gc.test.ts#L65-L72)).
     - Removed or replaced inline/cover image: removed from `blog_article_media` / cover column on save; once neither locale nor cover references it and it exceeds the 24 h age threshold, `just media-gc` deletes the registry row first and RustFS object second. *(Note: if removed from a published article >24 h after upload, a 60 s `swr`-cached HTML page could briefly point to a deleted object if `media-gc` runs within that 60 s window — identical to existing About hero and Product image replacement behavior.)*

---

## 5. Open decisions and hand-offs for downstream tickets

1. **Confirm Option B (ProseMirror JSON in `jsonb` + Zod + Vue renderer) vs Option A (sanitized HTML)** in the blog domain/architecture grilling ticket and record the decision as an amendment to ADR-0028 or a companion ADR (leaving About and Policy pages unchanged).
2. **Confirm Typed internal links (`external` / `perfume` / `shop`) vs Constrained relative shop paths** — and whether `/shop` filter query strings (e.g., `?brand=<uuid>`, `?note=<uuid>`, `?gender=women`) should be allowed in shop-page links.
3. **Confirm shared vs per-locale cover image** on the paired Article record (both work cleanly with the `media-gc` and promotion rules in §4, with slightly different promotion trigger when only one locale is published).
4. **Set editorial bounds** in `.specs/admin-blog/spec.md`: max body size/characters, max inline images per locale, max inline Perfume cards per locale, max alt-text length (e.g., 150 chars matching About), whether headings allow marks (`bold`/`italic`/`link`), and whether draft articles support hard-delete (`ON DELETE CASCADE` on `blog_article_media.article_id`).
5. **Confirm whether `perfumeCard` references need a join table (`blog_article_perfumes`)**: recommended so admin can see or audit perfume references and `perfume` deletion stays `RESTRICT`ed (perfumes are already archive-only in v1); archived/unpublished perfumes are silently omitted from public article rendering via existing `perfumeCards()`.
6. **Build-slice verification checklist:** lockstep `@tiptap/*` version resolution in `pnpm-lock.yaml`; `xssValidator: false` on `/api/v1/admin/blog/**` in `nuxt.config.ts`; `.ProseMirror` / `.ProseMirror-gapcursor` / `.ProseMirror-selectednode` CSS in `app/assets/css/tailwind.css`; Playwright `securitypolicyviolation` check on the production build; storefront bundle check confirming zero Tiptap bytes; and manual Persian IME / ZWNJ / RTL arrow / Word-paste test.

[tiptap-editor]: https://tiptap.dev/docs/editor/api/editor
[tiptap-bold]: https://tiptap.dev/docs/editor/extensions/marks/bold
[tiptap-italic]: https://tiptap.dev/docs/editor/extensions/marks/italic
[tiptap-quote]: https://tiptap.dev/docs/editor/extensions/nodes/blockquote
[tiptap-image]: https://tiptap.dev/docs/editor/extensions/nodes/image
[tiptap-link]: https://tiptap.dev/docs/editor/extensions/marks/link
[tiptap-vue-nv]: https://tiptap.dev/docs/editor/extensions/custom-extensions/node-views/vue
[tiptap-gap]: https://tiptap.dev/docs/editor/extensions/functionality/gapcursor
[tiptap-drop]: https://tiptap.dev/docs/editor/extensions/functionality/dropcursor
[tiptap-trailing]: https://tiptap.dev/docs/editor/extensions/functionality/trailing-node
[tiptap-a11y]: https://tiptap.dev/docs/guides/accessibility
[sanitize-readme]: https://github.com/apostrophecms/apostrophe/tree/main/packages/sanitize-html#readme
