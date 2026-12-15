# Landing

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

The public landing page has a fixed design and section order: **hero (with search and carousel), Offers, Popular, Why us, Notes, FAQ**, followed by the storefront footer. Offers is specified in `.specs/promotions/spec.md` and is omitted when nothing qualifies. The page is not a general-purpose page builder. Search behavior is specified in `.specs/catalog-browsing/spec.md`; editable content and FAQ ordering are specified in `.specs/shop-content/spec.md`. The landing has no Best seller, Suggested, About-excerpt, category-link or contact section in v1 (Best seller and Suggested remain catalog sorts; About is reached through the shell navigation and footer; contact and social links live in the footer). Visual style follows Figma (file `CC2UAvtrSVZeDoH9pWni5m`, Landing frames `9:2` light and `10:2` dark); where this spec and Figma differ, this spec wins and the difference is recorded below.

## Requirements

### Requirement: Landing is public and fixed-layout

A guest MUST be able to open the landing page. Its layout and section order MUST be implemented in code and MUST NOT be reorderable or extendable through an admin page builder. Configurable content is limited to the explicit controls in this spec and `.specs/shop-content/spec.md`.

#### Scenario: Guest opens landing

- **WHEN** a guest opens the landing page
- **THEN** the fixed landing layout is displayed using the active locale and theme, in the order hero (with search and carousel), Offers, Popular, Why us, Notes, FAQ, with Offers omitted entirely when it has nothing to show

### Requirement: Hero carousel

The first region is a hero card containing a fixed badge, headline, subline and the landing search bar (in place of the former "Shop the edit" button) above a carousel of perfumes.

**Source.** The carousel lists up to 10 perfumes: `PopularRanking.top(10)` in rank order, then, when fewer than 10 perfumes are eligible, filled with the newest published perfumes (publication timestamp descending, then slug ascending) not already listed. This fill is a **hero-only exception** to the no-padding rule of `PopularRanking`; Popular sections, the mega-menu Popular panel and the Popular sort never use it. Drafts and archived perfumes MUST NOT appear. There is no admin interface to choose or reorder hero perfumes. This replaces the earlier "slider shows the newest published perfumes" rule.

**Slides.** Each slide is an arch-shaped image link to the perfume page showing the primary image, the localized name and an always-visible localized "From [lowest enabled-size price] Toman/تومان" pill using the catalog price rule. A published unavailable perfume stays in the carousel, its picture is visibly dimmed (the text keeps full contrast), shows an "Unavailable" label in place of the price, and offers no purchase action.

**Layout.** A multi-up row that advances one slide at a time and loops: 5 slides visible at desktop, 3 at tablet, about 1.5 on mobile (the next slide peeks). Direction follows RTL/LTR.

**Playback and accessibility.** Autoplay starts only after hydration and advances every 4 seconds. It pauses on hover, keyboard focus within the carousel, touch interaction and while the tab is hidden, and never runs under `prefers-reduced-motion`. There is no Pause/Play button on the hero slider. Previous/Next controls are always present when scrollable and keyboard-operable. The region has carousel semantics and announces slide changes through a polite live region only while autoplay is off.

**Edge states.** With fewer slides than fit the row, they render statically with no autoplay or arrows. With no eligible perfumes, the hero card keeps its heading and search bar and the carousel row is replaced by a concise localized empty message. The slides are part of the server-rendered HTML; the first slide image is preloaded with high fetch priority, the others load lazily, and all images have fixed dimensions.

#### Scenario: Fewer than ten Popular perfumes

- **GIVEN** six perfumes have a positive Popular score and twelve are published
- **WHEN** the landing loads
- **THEN** the carousel shows the six in Popular order followed by the four newest published perfumes not already listed

#### Scenario: Unavailable perfume in the carousel

- **GIVEN** a listed perfume is published but unavailable
- **WHEN** the carousel renders it
- **THEN** it is dimmed, labelled "Unavailable" instead of showing a price, and still links to its page

#### Scenario: No published perfumes

- **WHEN** no published perfume exists
- **THEN** the hero card shows its heading and search bar and a localized empty message in place of the carousel

### Requirement: Landing search with live suggestions

Inside the hero card, directly between the subline and the carousel (in place of the former "Shop the edit" button), the landing MUST show a search box that follows `.specs/catalog-browsing/spec.md` ("Landing search suggestions"). Typing shows an inline suggestion panel; the final option always navigates to the catalog search result page (`/shop?q=`).

Below `lg` the search takes the screen while it is in use (owner request 2026-11-09): focusing the field blurs the page behind it, pins the field to the top of the visible viewport with a Cancel button beside it, and lists the suggestions below it within the room the on-screen keyboard leaves (the list scrolls inside that room). Cancel, Escape, a tap on the blurred page or a navigation closes it and returns the field to its place. The field stays the same element throughout, so focus and the keyboard are kept. Desktop is unchanged.

#### Scenario: Searching on a phone

- **GIVEN** a phone-width viewport on the landing page
- **WHEN** the shopper focuses the search field and types
- **THEN** the page behind is blurred, the field sits at the top of the screen, the tab bar is hidden, and the suggestions appear below the field without reaching past the visible viewport
- **WHEN** the shopper taps Cancel
- **THEN** the overlay closes, the field returns to its place in the page, loses focus, and the tab bar returns

### Requirement: Popular section

The Popular section has a fixed localized eyebrow and heading and four single-select tabs: **Women** (gender women or both), **Men** (men or both), **Cold** (temperature cold) and **Warm** (temperature warm). Women is the default. Each tab lists up to 7 perfumes from `PopularRanking.top(7, filter)` (see catalog-browsing); a perfume with a Popular score of 0 is not eligible and nothing is padded.

**Grid.** Rank 1 is the large card. Desktop uses the Figma bento layout (one large card plus six small); tablet uses 3 columns with the large card spanning 2×2; mobile uses 2 columns with the large card spanning the full row. With fewer than 7 items they fill in rank order and a single item shows as the large card.

**Cards.** Each card shows the primary image, the localized name, the localized "From [lowest enabled-size price] Toman/تومان" price and a favorite heart, and links to the perfume page. An unavailable perfume is dimmed with an "Unavailable" label in place of the price. A guest activating the heart opens the sign-in dialog and the favorite completes once after sign-in (guest-favorite rule). The filled/unfilled heart state is applied only after the client session read.

**View all.** A centered "View all popular" button under the grid links to `/shop?sort=popular` plus the active tab's filter (`gender=women`, `gender=men`, `temperature=cold` or `temperature=warm`) through the shared route helper.

**States.** The Women tab is server-rendered. Other tabs load on selection and are cached; loading shows same-height placeholder cards; an empty tab shows a concise localized message and stays selectable; if every tab is empty the section keeps its heading and position; an error shows a message with Retry. Tabs follow the tablist/tab/tabpanel pattern with a roving tabindex, arrow keys mirrored in RTL, and Home/End. They are implemented with the design-system `ShopTabs` (fixed, caller-supplied ids). It was introduced when Reka's generated ids differed between server and client and left `aria-labelledby`/`aria-controls` pointing at nothing (found with axe in a real browser); that root cause is fixed in the shell (see the decision log), so `ShopTabs` may be replaced by Reka Tabs later without changing behavior.

#### Scenario: Switching to an empty tab

- **GIVEN** no perfume with temperature cold has a positive Popular score
- **WHEN** a shopper selects Cold
- **THEN** a localized empty message replaces the grid and every tab remains selectable

#### Scenario: Guest favorites from the section

- **WHEN** a guest activates a heart on a Popular card
- **THEN** the sign-in dialog opens and, after successful sign-in, the favorite is saved once if the perfume is still published

### Requirement: Why us section

The section has a fixed localized eyebrow and heading («چرا پیدا» / "Why Peyda") above exactly three points: **Just the size you want**, **Start with a scent you love**, **To fit your budget**. Copy is fixed fa/en text in the i18n files and is not admin-editable. The visual treatment is the "Arches" design: three arch-topped panels, the middle panel dropped lower for rhythm, each with an icon badge, built from storefront tokens in light and dark. Hover lifts a panel 4 px; panels fade up in sequence on first view; both effects are disabled under `prefers-reduced-motion`. On mobile the panels stack in one column and the middle panel's offset is removed. The throwaway prototype is on branch `prototype/why-us`.

### Requirement: Notes section

The section shows the fixed heading "Choose a note" and subline "The impressions a perfume brings to mind" (fixed fa/en copy) above centered chips. The notes are produced by the same shared server function and rule as the Shop mega menu Notes panel (`.specs/storefront-shell/spec.md`): notes referenced by at least one published perfume (published unavailable counts), ordered by published-perfume count descending, then localized name ascending, then `id`, capped at 10. There is no admin control and no trailing "more" chip.

Each chip is a link (not a toggle) to the catalog filtered by that note through the shared route helper (`/shop?note=<id>`). It shows the note's round image when the admin supplied one, otherwise an initial-letter badge, plus the localized label. There is no persistent selected state; Figma's dark chip is the hover, focus and pressed appearance. Chips are centered and wrap onto extra rows at every width without horizontal scrolling. The section is server-rendered. When no published perfume references any note, or the notes data failed to load, the whole section (heading and spacing) is omitted.

#### Scenario: No notes referenced

- **WHEN** no published perfume references a scent note
- **THEN** the landing renders no Notes heading, chips or reserved spacing

### Requirement: FAQ section

The landing MUST display all saved bilingual FAQ entries in saved order; every saved entry is public. FAQ topic coverage is editorial and is not enforced by the application. FAQ entry content and ordering are admin-managed under `.specs/shop-content/spec.md`; the section's visual structure remains fixed.

**Behavior.** A single-open, collapsible accordion; the first item is open by default (a `#faq` deep link changes nothing about this). Expand/collapse animates the height briefly and is instant under `prefers-reduced-motion`. It is built on the shared accordion primitive through a design-system wrapper, preserving Reka UI keyboard and ARIA behavior.

**Look.** Figma's stacked rounded rows with a +/− indicator on storefront tokens, in a 960 px column under a fixed localized "Questions" heading, following the same eyebrow/heading/spacing rhythm as the Why us section without the arch shape.

**Content.** Questions and answers render as plain text with line breaks preserved (`white-space: pre-line`); markup is shown as text and never executed. Every answer is present in the server-rendered HTML (crawlable); closed answers are not displayed. The viewer's locale version is displayed. All entries show in admin order with no "show more".

**Empty and failure.** If no FAQ entries exist or the FAQ data failed to load, the entire section is omitted, including its heading and reserved vertical spacing, and the shell hides its FAQ links.

### Requirement: Shell, rendering mode and FAQ anchor

The landing page renders inside the storefront shell (header, footer, mobile bars) specified in `.specs/storefront-shell/spec.md`; the landing spec does not restate it. The landing is a shared-cached `swr` SSR page (60 s), not build-time prerendered, because it embeds runtime data. Its HTML MUST be identical for every visitor and MUST NOT contain session data; the header auth slot and heart states are filled by client session reads. This replaces the earlier `prerender: true` assumption of ADR-0013 (superseded by ADR-0023).

The FAQ section MUST carry the anchor `id="faq"` so the shell's FAQ links (`/#faq`, `/en/#faq`) land on it from any page, with a scroll margin equal to the sticky header height, and focus MUST move to the FAQ heading when such a link is followed. When the FAQ section is omitted the FAQ links are hidden by the shell, so no link targets a missing anchor.

#### Scenario: Visitor follows the FAQ link from another page

- **GIVEN** at least one FAQ entry exists
- **WHEN** a visitor activates the header FAQ item on `/about`
- **THEN** the app navigates to `/#faq` (or `/en/#faq`), the FAQ heading is visible below the sticky header and has focus

#### Scenario: Cached landing HTML

- **WHEN** a guest and a signed-in user request the landing page
- **THEN** both receive the same cached HTML, and the signed-in state appears only after the client session read

### Requirement: Landing data loading

The landing gets its first-screen data from one aggregated public read, `GET /api/v1/public/landing`, on the public-cache allowlist (`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, ADR-0023). It returns the hero items, the Women Popular tab, the notes and the FAQ entries, with Persian and English labels both included (one cache entry serves both locale routes; the client picks the language), and no user or session data. The page prefetches it on the server into the Vue Query cache so these sections are in the cached HTML. Search suggestions, the other Popular tabs (`GET /api/v1/catalog/popular`, see catalog-browsing) and viewer data are separate calls.

**Failure isolation.** The server builds each section independently. A failed section is returned flagged as failed with the other sections intact, and the error is logged with the correlation ID. The section then renders its own state: hero and Popular show an error with Retry; Notes and FAQ are omitted. Because the cached HTML may hold a failed section for up to 60 s, the client re-fetches any failed section immediately after hydration.

**Viewer data.** After hydration a signed-in visitor makes one private, `no-store` call returning which of the visible perfume ids are favorited (see catalog-browsing); guests make none.

**Performance.** Only the hero (including the search combobox inside it) is above the fold and hydrates with the page (the combobox remains a real GET form, and text typed before hydration is kept). Why us, Notes and FAQ are server-rendered and hydrate lazily when scrolled into view. Popular hydrates with the page: lazily hydrating components that carry generated ids breaks server/client id agreement. Layout shift on the page stays within the CLS budget of ADR-0023.

#### Scenario: One section fails

- **GIVEN** the notes query fails while the other sections succeed
- **WHEN** the landing is rendered
- **THEN** the page renders without the Notes section, the failure is logged, and the client retries the notes section after hydration

## Figma differences recorded

- Figma's "Why pick us" three plain numbered cards are replaced by the Arches design above (owner decision).
- Figma's hero shows a "Shop the edit" button above the carousel and a separate search bar below the hero; the landing search bar replaces the "Shop the edit" button inside the hero card, and the hero slider omits the Pause/Play button (owner request).
- Figma's hero shows a "From" pill on one arch only; this spec shows it on every slide.
- Figma's Popular section has no "View all" control; this spec adds one.
- Figma has no states for loading, empty, error, unavailable or reduced motion; they are completed from the closest existing patterns using shop tokens.
