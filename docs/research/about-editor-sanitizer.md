# Rich-text editor and server sanitizer for the About body

- **Ticket:** GitHub issue #274 (child of map #273). Feeds: *About content model and public contract*, *Admin Shop content: About and Contact tabs*.
- **Researched:** 2026-10-26. Nothing was added to `package.json` or the app. All experiments ran in a scratch directory outside the repo.
- **Status:** findings only. The recommendation is not an accepted decision until the product owner confirms it and an ADR or `package.json` change records it.

## Recommendation

| Concern | Pick | Version to declare |
| --- | --- | --- |
| Editor (admin, client only) | **Tiptap 3** (ProseMirror), assembled from individual extensions, not `StarterKit` | `^3.32.0` |
| Server sanitizer (Nitro, no DOM) | **`sanitize-html`** with a strict allow-list | `^2.18.1` (+ `@types/sanitize-html` dev) |
| Trust boundary | The server sanitizer. The editor schema is a UX convenience and a second layer, never the guarantee. | n/a |

Exact additions (versions are the `latest` dist-tags seen on 2026-10-26):

```jsonc
// dependencies
"@tiptap/vue-3": "^3.32.0",
"@tiptap/core": "^3.32.0",
"@tiptap/pm": "^3.32.0",
"@tiptap/extension-document": "^3.32.0",
"@tiptap/extension-paragraph": "^3.32.0",
"@tiptap/extension-text": "^3.32.0",
"@tiptap/extension-heading": "^3.32.0",
"@tiptap/extension-list": "^3.32.0",   // BulletList, OrderedList, ListItem
"@tiptap/extension-link": "^3.32.0",
"@tiptap/extensions": "^3.32.0",       // UndoRedo (undo/redo)
"sanitize-html": "^2.18.1"
// devDependencies
"@types/sanitize-html": "^2.16.2"      // sanitize-html ships no types
```

- Every `@tiptap/*` package is MIT, and `@tiptap/core`, `@tiptap/pm` and `@tiptap/extension-*` all pin the same exact version as peers, so keep all of them on one version (one Renovate group). `@tiptap/pm` and `@tiptap/core` are peers of `@tiptap/vue-3` and of the extensions and must be declared explicitly under pnpm. `@floating-ui/dom` is a peer of `@tiptap/vue-3` (only needed for its bubble/floating menus, which we do not use); declare it only if pnpm reports an unmet peer.
- **Do not add:** `@tiptap/starter-kit` (pulls in code, blockquote, hr, bold, italic, strike, underline, code-block, hard-break, etc.; each one widens the schema), `@tiptap/html` (its server entry needs `happy-dom`, see below), `happy-dom` as a production dependency, `dompurify`, `jsdom`, `isomorphic-dompurify`.
- No install scripts in any recommended package (checked all 116 packages of a scratch install; the only script was `esbuild`'s, which the repo already allow-lists in `pnpm-workspace.yaml`).
- Marks: the spec lists only headings, paragraphs, lists and links, so the mark set is **link only**. Bold/italic would need `@tiptap/extension-bold`/`-italic` (both MIT, tiny) and a spec change; not recommended unless the owner asks.

## Why this and not the alternatives

### Editor candidates

| Option | Verdict |
| --- | --- |
| **Tiptap 3** (`@tiptap/vue-3`) | Recommended. First-party Vue 3 bindings, headless (we style it with Tailwind and shadcn-vue primitives), schema-driven so unsupported nodes and marks cannot exist, MIT, releases roughly weekly (v3.32.0 on 2026-10-13). |
| Markdown-subset `<textarea>` + server renderer (`micromark`) | Viable fallback, much smaller. Rejected as the default because the written spec asks for a "constrained rich-text editor" (`.specs/shop-content/spec.md`, Bilingual About content), so choosing it needs a spec amendment, and it is a poor fit for non-technical shop staff typing Persian. See the comparison below. |
| Lexical | Not evaluated in depth (no first-party Vue 3 binding was found in the npm metadata checked; `lexical@0.52.0`, MIT). |
| Milkdown | Not evaluated in depth (`@milkdown/kit@7.22.3`, MIT; a Markdown-first, plugin-based layer over ProseMirror, so it adds a layer over what Tiptap already provides). |
| CKEditor 5 / Quill / Editor.js | Not evaluated; out of scope for a headings/lists/links editor. Licence terms and Vue integration were not checked. |

**Markdown-subset textarea comparison** (`micromark` 4.0.3, MIT; size was measured only for `marked`, ~14 KB min+gzip, `micromark` not measured):

- `micromark` is safe by default: `allowDangerousHtml` defaults to `false` (HTML is shown as text) and `allowDangerousProtocol` defaults to `false` (links limited to `http`, `https`, `irc`, `ircs`, `mailto`, `xmpp`, plus relative URLs) ([micromark readme, "Options" and "Security"](https://github.com/micromark/micromark#options)). `marked` is not: its own README tells you to sanitize the output with DOMPurify or sanitize-html.
- It still produces HTML, so the server-side sanitizer is still needed as defence in depth, and the stored column is HTML (`shop_about.body_html_fa/en`), so there is no dependency saving on the server side.
- Costs: no WYSIWYG, no safe-link dialog, Persian digit lists (`۱.`) are not Markdown list markers, and the admin has to learn syntax. These are product-fit problems, not security problems.
- If the owner prefers it: add `micromark` `^4.0.3` instead of all the `@tiptap/*` packages, keep `sanitize-html` unchanged, and amend the spec wording.

### Sanitizer candidates

| Option | Runs on Nitro without a browser DOM | Notes | Verdict |
| --- | --- | --- | --- |
| **`sanitize-html` 2.18.1** | Yes. Pure JS on `htmlparser2`; builds output tag by tag, so there is no DOM and no reparse | MIT. 2.x requires Node `>=22.12` (fine for Node 24). Maintained in the `apostrophecms/apostrophe` monorepo (`packages/sanitize-html`, repo pushed 2026-10-23); the old `apostrophecms/sanitize-html` repo is archived, so file issues in the monorepo. | **Recommended** |
| DOMPurify 3.4.17 + `jsdom` | Needs a DOM. DOMPurify's own README: server use requires a DOM, "strongly recommend" the latest `jsdom` | Apache-2.0 OR MPL-2.0. Best-known sanitizer, but `jsdom` 30 is ~5.5 MB unpacked with ~20 direct dependencies and a Node `^24.15` engine floor, and it becomes part of the trusted computing base. `isomorphic-dompurify` is only a wrapper over the same pair. | Good alternative if the owner insists on DOMPurify (ADR-0016 names it). |
| DOMPurify + `happy-dom` (or `linkedom`) | Yes, but DOMPurify says happy-dom "are not considered safe at this point" and will likely lead to XSS | `happy-dom` also has repeated critical/high advisories (below). | **Rejected** |
| Tiptap server round trip (`@tiptap/html/server`) | Needs `happy-dom` (it constructs `new Window()` from it) | Elegant (one schema for editor and server) but rests on the DOM shim DOMPurify warns about. | Rejected as the security boundary |
| `xss` (js-xss) 1.0.17 | Yes | MIT, 1.0.17 published 2026-10-24. Not examined beyond metadata. | Not preferred |

A fully DOM-free alternative is to store the ProseMirror JSON and render it with a hand-written, escaping serializer instead of storing HTML. It is the safest design, but the existing columns and the map's contract are `body_html_*`; changing the contract is the map's decision, so it is noted only as an option.

## Findings, with evidence

### 1. Vue 3 / Nuxt 4 / Node 24 / ESM

- `@tiptap/vue-3@3.32.0` has peers `vue ^3.0.0`, `@tiptap/core`, `@tiptap/pm`, `@floating-ui/dom ^1.0.0`; the repo has `vue ^3.5.43` (npm metadata for `@tiptap/vue-3`). Tiptap's Nuxt install page uses `@tiptap/vue-3 @tiptap/pm @tiptap/starter-kit` with `useEditor` and `EditorContent` inside a normal component ([Tiptap, Install on Nuxt](https://tiptap.dev/docs/editor/getting-started/install/nuxt)). That page says nothing about SSR or hydration, so this was not found in primary docs; we must handle it ourselves (below).
- Editor lifecycle is browser-only. The editor needs `document`. Render it inside `<ClientOnly>` and load it with a dynamic import (`defineAsyncComponent`) so it never ships in storefront bundles and never runs in Nitro. The core API supports `element: null` and `editor.mount()` for SSR-like environments ([Tiptap, Editor API](https://tiptap.dev/docs/editor/api/editor)), but we do not need that if the component is client-only. The admin pages are SSR with `cache: false` (ADR-0023), so the editor mounts after hydration.
- `sanitize-html@2.18.1`: `engines.node >=22.12.0`, CJS (`main: index.js`, no `exports`/`types`). A plain `import sanitizeHtml from "sanitize-html"` worked under Node's ESM loader in the experiment. **Not verified:** that Nitro's `node-server` build traces and externalizes it correctly (build was not run). The implementing slice must confirm in `.output/`.
- Node here was 22.23.2 (sandbox); Node 24 was not available locally. `sanitize-html` and Tiptap declare no Node 24 incompatibility; verify in CI on Node 24.

### 2. Restricting nodes, marks and link URLs

Tiptap builds the ProseMirror schema from the extensions you list, so anything else cannot be created by typing, commands or pasted HTML (unknown tags are dropped by the parser). With the recommended set, in an experiment using `generateJSON`/`generateHTML` from `@tiptap/html/server` and the same extensions:

- `<b>`, `<script>`, `<img onerror>`, `<iframe>`, `style`, `onmouseover`, `dir` and unknown elements were all dropped; `<h1>`/`<h4>` degrade to paragraphs unless `Heading.configure({ levels: [2, 3] })` is widened. List items get a `<p>` child (`<li><p>..</p></li>`), so the sanitizer and the CSS must allow and style that.

Configuration to use:

```ts
const SafeLink = Link.extend({
  // The default mark also keeps `target`, `rel`, `class`, `title` from pasted HTML. Keep only href.
  addAttributes() { return { href: { default: null, parseHTML: (el) => el.getAttribute("href") } } },
}).configure({
  autolink: false, openOnClick: false, linkOnPaste: true, defaultProtocol: "https", protocols: [],
  isAllowedUri: (url) => isSafeUrl(url),  // single shared validator, see below
  HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null, class: null },
});
```

- **Default `isAllowedUri` is too permissive.** In `@tiptap/extension-link@3.32.0` source, the default accepts `http`, `https`, `ftp`, `ftps`, `mailto`, `tel`, `callto`, `sms`, `cid`, `xmpp`, relative paths, `#fragment`, **and protocol-relative `//evil.com`** (experiment: `defaultValidate("//evil.com") === true`). It correctly rejects `javascript:`, `JaVaScRiPt:`, tab-split `java\tscript:`, `data:` and `vbscript:`. The option exists exactly for this: `isAllowedUri(url, { defaultValidate, protocols, defaultProtocol })` ([Tiptap, Link extension](https://tiptap.dev/docs/editor/extensions/marks/link)). An earlier real advisory, GHSA-vhrc-hgrq-x75r (low, fixed in 2.10.4), was a `javascript:` URL through `setLink`; we are on 3.x and also validate ourselves.
- With the override above (`new URL(url)` and protocol in `http:`, `https:`, `mailto:`, `tel:`), the experiment output was `javascript:`, `//evil.com` and `/about` links removed (text kept), and `target`, `class`, `title` and `rel="opener"` from the input replaced by `rel="noopener noreferrer nofollow"`.
- Put `isSafeUrl` in one shared module (for example `shared/` or `app/utils` plus `server/utils`, whichever the repo's layering allows) and use it in three places: the editor's link dialog (inline validation message), the `isAllowedUri` option, and the server sanitizer's `transformTags.a`. Decide with the owner whether `mailto:`/`tel:` are in v1 (the contact info already has separate fields) and whether relative internal links such as `/shop` are wanted; the experiment config below rejects relative links.
- RTL: Tiptap core has a `textDirection: 'ltr' | 'rtl' | 'auto'` editor option; unset adds no `dir` attribute ([Tiptap, Editor API](https://tiptap.dev/docs/editor/api/editor)). Set it per field (`rtl` for the Persian field, `ltr` for English) so the two side-by-side editors behave correctly. The stored body carries no `dir`; the public page wrapper owns direction from the locale, which also matches how `fa`/`en` bodies are stored in separate columns.

### 3. Server-side sanitization

Experiment (scratch, `sanitize-html@2.18.1`) with this config, applied on write (and cheap enough to re-apply on read of a shared-cached page):

```ts
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"])
const isSafeHref = (href: string) => { try { return SAFE_PROTOCOLS.has(new URL(href).protocol) } catch { return false } }

export const aboutBodyOptions: sanitizeHtml.IOptions = {
  allowedTags: ["h2", "h3", "p", "ul", "ol", "li", "a", "br"],
  allowedAttributes: { a: ["href", "rel"] },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  nestingLimit: 6,
  transformTags: {
    h1: "h2", h4: "h3", h5: "h3", h6: "h3",
    // Keep tagName constant. See the note below about per-instance tag switching.
    a: (_tag, attribs) => attribs.href && isSafeHref(attribs.href.trim())
      ? { tagName: "a", attribs: { href: attribs.href.trim(), rel: "noopener noreferrer nofollow" } }
      : { tagName: "a", attribs: {} },
  },
}
```

Observed results: `<script>`, `<iframe>`, `<img onerror>`, `<svg><script>`, `<math>`, `<style>`, `<noscript>` payloads and `style`/`on*`/`target`/`class` attributes were all removed with text kept; `javascript:` (any case, entity/tab-obfuscated), `data:`, `//evil.com` and relative hrefs lost their `href`; Persian text and percent-encoded Persian URLs survived intact; running the sanitizer twice gives the same string (idempotent, worth a unit test).

- **Pitfall found:** returning `{ tagName: "span" }` from the `a` transform for bad links produced mismatched output (`<a ...>m</span>`). Keep `tagName: "a"` and drop the `href`; an `<a>` without `href` is inert (style `a:not([href])` as plain text). Open question for the owner: reject the save (422 with a field error) when a link is unsafe, or sanitize silently. The spec allows either ("rejected or sanitized"); rejecting gives better feedback and the editor should already prevent it.
- **Do not widen the parser or tags.** The `sanitize-html` README warns that changing `parser` settings (especially `decodeEntities: false`) is risky, and that allowing `script` or `style` leaves you open to XSS. Never add `svg`, `style`, `textarea`, `noscript`, `xmp`, `iframe`, `select`, `option` or their attributes.
- **Maintenance reality (important for risk):** GitHub advisories for `sanitize-html` show a high rate of bypass reports in 2026, nearly all in parser edge cases that a tiny allow-list reduces but does not remove: GHSA-rpr9-rxv7-x643 (critical, `xmp` raw text, fixed 2.17.4, 2026-05-14), GHSA-vccv-cmxp-4j9h (incomplete URI scheme validation on other attributes, fixed 2.17.5), GHSA-jxwj-j7wr-gfrw (`</textarea/>` mXSS, fixed 2.17.6), GHSA-g8qq-57p8-ggw5 (SVG SMIL, 2.17.7), GHSA-x3q4-9hxx-gx8m (nonTextTags discard region, `<noscript>` rendered, 2.18.0), GHSA-cv27-6wvh-8x7j (meta refresh, 2.18.0), GHSA-374f-7chj-9948 (SMIL namespace, 2.18.0), GHSA-c9rx-x947-fp3h (recursion in discarded iframe fallback, 2.18.1, 2026-10-21). All are fixed in `2.18.1`, the declared minimum. Treat the sanitizer as a dependency that must be updated quickly: Renovate with an immediate (not weekly-grouped) lane for `sanitize-html` and `@tiptap/*`, `pnpm audit` in CI (already in ADR-0016), and an XSS regression corpus test (payloads above plus any future GHSA PoC).
- DOMPurify is not safer by reputation alone: 2026 advisories include critical GHSA-cg2g-xh64-v4q7 and high GHSA-mrv2-3pqr-j5jr (both fixed in 3.4.17), and its server path adds `jsdom` to the trusted base. The deciding factors here are no DOM on the server and a small dependency tree, not a claim that `sanitize-html` has fewer bugs.
- Defence in depth that already exists: ADR-0025 sets `script-src 'self' 'strict-dynamic' <hashes>`, `script-src-attr 'none'`, no `'unsafe-inline'`/`'unsafe-eval'`. That blocks inline event handlers and `javascript:` navigations from executing even if a bypass stored one. It is a mitigation, not a substitute: injected links, forms or text content would still render.

### 4. CSP (ADR-0025) and shared-cached SSR (ADR-0023)

- **Tiptap injects a `<style>` at runtime.** In `@tiptap/core@3.32.0` `createStyleTag()` creates a `<style data-tiptap-style>` via `document.createElement` and sets `innerHTML`, enabled by the default option `injectCSS: true`; `injectNonce` can add a `nonce` ([Tiptap, Editor API](https://tiptap.dev/docs/editor/api/editor)). ADR-0025 uses hashes and `nonce: false`, with `style-src 'self' <style hashes>` computed from the SSR body. A runtime-created style element has no hash and would be blocked in production. **Set `injectCSS: false`** and put the (~40 lines) `.ProseMirror` rules in our own CSS (take them from `style` in `@tiptap/core`'s source) in `app/assets/css/tailwind.css` or a scoped admin stylesheet. `style-src-attr 'unsafe-inline'` already covers ProseMirror's `style` attribute use, and `prosemirror-view` does not create `<style>` elements (grep of its dist: none).
- **Verification still needed:** the ADR's integration test ("every inline hash is in the header") plus a Playwright `securitypolicyviolation` listener on the admin About tab in the production build, to prove the editor raises no violations.
- **Public page:** rendering the stored HTML with `v-html` produces plain static markup with no inline script or style, so the page hash set and the cached body are unchanged, and two requests to the `swr` About route stay byte-identical (no per-request values). ADR-0016 allows `v-html` only after sanitization, which this provides; the `v-html` must take only the sanitized column, never raw admin input. The Tiptap and ProseMirror code never runs on storefront pages.
- Admin pages are private SSR (`cache: false`), so the editor adds nothing to shared-cache keys.

### 5. Keyboard, ARIA, Reka UI

- Tiptap is headless: "it's up to you to make sure that the editor is accessible" ([Tiptap, Accessibility guide](https://tiptap.dev/docs/guides/accessibility)). The guide recommends `role="textbox"`, `role="toolbar"` and warns that VoiceOver may run block elements together (suggests a zero-width space via CSS). `@tiptap/core@3.32.0` already sets `role="textbox"` on the content element and merges it with `editorProps.attributes`, where we add `aria-multiline="true"`, `aria-label`/`aria-labelledby` (the form field label) and `aria-describedby` (help and error text).
- Build the toolbar from shadcn-vue/Reka UI (`Toggle`/`ToggleGroup` or `Toolbar` from the declared `reka-ui`; `components/ui/` currently has no toggle or toolbar, so add them with the shadcn-vue CLI, which writes source files rather than a new npm dependency). Reka gives roving tabindex and arrow-key navigation; give each button `aria-pressed` for marks/blocks, an `aria-label`, and a visible focus ring. ProseMirror keymaps give Enter/Backspace list behaviour and `Mod-z` undo with `UndoRedo`; Tab must leave the editor (do not bind Tab to list indent unless an escape path exists; WCAG 2.1.2 no keyboard trap). The link dialog should reuse the existing `dialog`/`popover` + `input` + `form` primitives with the shared URL validation.
- Admin theme boundary (ADR-0012, ADR-0024): the editor chrome is admin, so use the default shadcn tokens, not the storefront Figma tokens. The content styling inside the editor and the public About page body are separate concerns (public body uses storefront typography tokens).
- RTL/LTR: `textDirection` per editor plus logical CSS properties for the toolbar. IME composition for Persian runs through ProseMirror's composition handling; **not verified here**, needs a manual Persian keyboard test (ZWNJ, Persian digits, paste from Word) in the editor slice.

### 6. Paste and XSS in the editor itself

- GHSA-c8x8-7fp4-3x9w (high, CVE-2026-104847): pasting attacker HTML into a ProseMirror editor could run script in `prosemirror-view` `< 1.42.3`. `@tiptap/pm@3.32.0` depends on `prosemirror-view ^1.42.6` (installed 1.42.8 in the experiment), so it is patched; keep the lockfile at or above it. Relevant because the About editor is admin-only: the risk is an admin pasting hostile HTML from a web page. Tiptap's own advisories GHSA-cp6q-959q-f8rh (`mergeAttributes` `__proto__`, fixed 3.30.4) and GHSA-j95f-988m-3j2f (Markdown ReDoS, 3.30.5) are also fixed in 3.32.0; the Markdown extension is not used.
- `linkifyjs` (a dependency of `@tiptap/extension-link`) had a high advisory in 2025 (GHSA-95jq-xph2-cx9h); `@tiptap/extension-link` now requires `^4.3.3`.

### 7. Bundle-size cost

Measured with esbuild (minified, ESM, tree-shaken, `vue` and `@floating-ui/dom` externalized) on the recommended extension set:

| Artifact | Minified | Gzip |
| --- | --- | --- |
| Editor entry (`useEditor`, `EditorContent`, Document, Paragraph, Text, Heading, BulletList, OrderedList, ListItem, UndoRedo, Link) | 374 KB | **~119 KB** |
| `marked` (markdown alternative) | 46 KB | ~14 KB |
| `sanitize-html` (server only, `postcss` external) | ~100 KB | n/a (never sent to browsers) |

Largest contributors in the editor bundle: `prosemirror-view` 99 KB, `@tiptap/core` 88 KB, `prosemirror-model` 45 KB, `prosemirror-transform` 32 KB, `@tiptap/extension-list` 22 KB, `linkifyjs` 20 KB. The cost is paid only on the admin About tab (lazy chunk); storefront bundles and Core Web Vitals budgets are untouched if the editor is dynamically imported and never referenced from storefront code. Install size on disk: `@tiptap/core` 3.3 MB unpacked (mostly sourcemaps and typings), `sanitize-html` ~0.4 MB plus `htmlparser2` and `postcss` (`postcss` is already in the tree via Tailwind/Vite).

### 8. Maintenance health and licences

| Package | Licence | Signals (npm and GitHub, 2026-10-26) |
| --- | --- | --- |
| `@tiptap/*` 3.32.0 | MIT | `ueberdosis/tiptap` pushed 2026-10-26, ~38.9k stars, releases roughly weekly (3.31.0 on 2026-09-01 through 3.32.0 on 2026-10-13). Company-backed; some features (collaboration, AI, comments, templates) are paid cloud/Pro extensions, none of which are in this set. ~910 open issues, as is usual for its size. |
| `prosemirror-*` | MIT | Maintained by Marijn Haverbeke; pulled in via `@tiptap/pm`. |
| `sanitize-html` 2.18.1 | MIT | Published 2026-10-14; monorepo active (pushed 2026-10-23), old repo archived. Frequent security releases (see above). |
| `@types/sanitize-html` 2.16.x | MIT | DefinitelyTyped; lags the library slightly. |
| `micromark` 4.0.3 (alternative) | MIT | Stable, unified collective; last publish 2026-09-26. |
| `dompurify` 3.4.17 (alternative) | Apache-2.0 OR MPL-2.0 | Very active; frequent advisories too. |

## Open risks and decisions

1. **Update velocity.** Both Tiptap/ProseMirror (paste XSS in 2026) and `sanitize-html` (about eight advisories since April 2026) have recent security fixes. Needs a fast Renovate lane, `pnpm audit` gating (ADR-0016) and a regression corpus. Pin minimums at the versions above.
2. **Sanitizer is the only hard guarantee.** If any code path writes `body_html_*` without calling it (seed scripts, imports, future policy pages), the guarantee is lost. Put the sanitizer in one service function used by both About and policy-page writers, test it, and consider re-sanitizing on read since the page is `swr`-cached.
3. **Nitro bundling of `sanitize-html`** (CJS, `htmlparser2` 12, `postcss`) was not exercised. Verify with a real `nuxt build` and a smoke test against `.output`.
4. **CSP:** `injectCSS: false` is required, otherwise the editor styles are blocked in production. Add the Playwright violation check on the admin About tab.
5. **Persian editing quality** (IME, ZWNJ, bidi in mixed Persian/English text, paste from Word) was not tested and needs manual verification in the editor slice. The Persian-RTL toolbar and shortcut labels also need localization.
6. **Spec questions for the owner:** (a) are `mailto:` and `tel:` links allowed in About bodies; (b) are relative internal links allowed; (c) reject or silently sanitize unsafe links on save; (d) are bold/italic wanted (not in the current spec); (e) h2/h3 only, with the page H1 owned by the layout (recommended) or also an H1; (f) confirm the editor's list items (`<li><p>`) are acceptable markup.
7. **Tiptap Pro/Cloud upsell:** docs pages mix free and paid extensions. Only the MIT packages listed above are required; never add an `@tiptap-pro` registry entry.
8. **Fallback:** if the owner decides a 119 KB gzip admin-only chunk or the Tiptap dependency set is too heavy, switch to the Markdown textarea + `micromark` + the same `sanitize-html` config (spec amendment needed).
9. **ADR:** the choice adds the project's first editor and sanitizer packages; ADR-0016 only says "sanitize with DOMPurify if needed". Record the sanitizer choice as an ADR (or amend ADR-0016's wording) and list the dependencies in ADR-0019.
10. **`happy-dom` is already a devDependency** (`^20.0.11`, tests). It had high advisories fixed in 20.8.8/20.8.9 and 21.0.4 (GHSA-6q6h-j7hj-3r64, GHSA-w4gp-fjgq-3q4g, GHSA-834v-8h66-3h79); keep the lockfile current, and keep it out of production dependencies.

## Sources

- Tiptap docs: [Editor API](https://tiptap.dev/docs/editor/api/editor), [Install on Nuxt](https://tiptap.dev/docs/editor/getting-started/install/nuxt), [Link extension](https://tiptap.dev/docs/editor/extensions/marks/link), [Accessibility guide](https://tiptap.dev/docs/guides/accessibility), [HTML utility](https://tiptap.dev/docs/editor/api/utilities/html) (says server generation "uses a virtual DOM"; it does not mention `happy-dom` or sanitization).
- Source read from the published npm tarballs, `@tiptap/core@3.32.0` (`createStyleTag`, `injectCSS`, `role: "textbox"`, `textDirection`), `@tiptap/extension-link@3.32.0` (`isAllowedUri`, `parseHTML`, `renderHTML`), `@tiptap/html@3.32.0` (`dist/server` imports `Window` from `happy-dom`), `prosemirror-view@1.42.8`.
- npm registry metadata (licence, peers, engines, publish dates, unpacked size): <https://registry.npmjs.org/> for `@tiptap/*`, `sanitize-html`, `@types/sanitize-html`, `dompurify`, `isomorphic-dompurify`, `jsdom`, `linkedom`, `happy-dom`, `xss`, `marked`, `micromark`, `markdown-it`.
- READMEs: [sanitize-html](https://github.com/apostrophecms/apostrophe/tree/main/packages/sanitize-html#readme) (parser warning, script/style warning, `nestingLimit`), [DOMPurify, "Can I use this on the server?"](https://github.com/cure53/DOMPurify#can-i-use-dompurify-on-the-server) (jsdom recommended, happy-dom not considered safe), [micromark options and Security](https://github.com/micromark/micromark#security), [marked README warning](https://github.com/markedjs/marked#readme).
- GitHub Advisory Database (queried with `gh api advisories?ecosystem=npm&affects=<pkg>`): GHSA-rpr9-rxv7-x643, GHSA-vccv-cmxp-4j9h, GHSA-jxwj-j7wr-gfrw, GHSA-g8qq-57p8-ggw5, GHSA-x3q4-9hxx-gx8m, GHSA-cv27-6wvh-8x7j, GHSA-374f-7chj-9948, GHSA-c9rx-x947-fp3h (sanitize-html); GHSA-cg2g-xh64-v4q7, GHSA-mrv2-3pqr-j5jr (DOMPurify); GHSA-c8x8-7fp4-3x9w (prosemirror-view); GHSA-cp6q-959q-f8rh, GHSA-j95f-988m-3j2f (`@tiptap/core`); GHSA-vhrc-hgrq-x75r (`@tiptap/extension-link`); GHSA-95jq-xph2-cx9h (linkifyjs); GHSA-6q6h-j7hj-3r64, GHSA-w4gp-fjgq-3q4g, GHSA-834v-8h66-3h79, GHSA-37j7-fg3j-429f (happy-dom).
- GitHub repository metadata and releases: `ueberdosis/tiptap`, `apostrophecms/apostrophe`, `apostrophecms/sanitize-html` (archived), `cure53/DOMPurify`.
- Repo constraints read: `AGENTS.md`, `.specs/shop-content/spec.md` (Bilingual About content), `.specs/constitution.md` (public content), `docs/adr/0012`, `0013` (superseded), `0016`, `0019`, `0023`, `0025`, `package.json`, `pnpm-workspace.yaml`.

## Experiments run (scratch directory, not in the repo)

- `sanitize-html` 2.18.1 against about a dozen XSS payloads with the config above (results in section 3).
- Tiptap link default vs strict `isAllowedUri`, and a Tiptap-schema round trip through `generateJSON`/`generateHTML` with the recommended extensions (section 2).
- esbuild bundle size of the editor entry vs `marked` (section 7).
- Not run: any Nuxt build, Playwright test, CSP check, Persian IME test or Node 24 run (Node 22.23.2 was the only runtime available in the sandbox).
