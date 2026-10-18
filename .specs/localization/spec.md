# Localization and formatting

## Scope

Phase: **v1**. The public shop and authenticated UI support Persian (`fa`, default) and English (`en`).

## Requirements

### Requirement: Locale routes and switching

The application MUST use Nuxt I18n `prefix_except_default`: Persian is served at unprefixed routes and English at `/en/...`. Locale switching MUST preserve the equivalent page where one exists (for example the same perfume slug/page concept or catalog state); when no equivalent localized route exists, navigate to the nearest safe localized route rather than a broken URL. Query parameters representing search, filters, and sorting should be preserved when semantically valid.

### Requirement: Language switch behavior

The URL is the only source of the active language: `/` is `fa`, `/en/` is `en`. The application MUST NOT keep a remembered-language cookie, redirect by saved preference, or detect the browser language (`detectBrowserLanguage` stays off), and the legacy `screen-preferences` cookie and its `setLocale` call are removed; an existing cookie is ignored. This keeps shared-cached pages free of cookie variation.

The language switch options MUST be real links (`switchLocalePath(code)`) carrying `lang` and `hreflang`, so they work without JavaScript and are crawlable. The target is the same page's equivalent in the other locale (including localized slugs and `/admin` ↔ `/en/admin`, which is a soft navigation that stays on the admin surface). Query string and hash are preserved unchanged unless a feature spec names a locale-bound parameter. When no equivalent route exists (for example an error page), the target is the other locale's home. The sign-in dialog and its OTP step stay open across the switch and re-render in the new language. The current locale's option is marked `aria-current="true"` and is not disabled. Menu items show native names ("فارسی", "English") with decorative flags; the trigger shows the short code. The control itself is specified in `.specs/storefront-shell/spec.md`.

#### Scenario: Switch preserves query and hash

- **WHEN** a visitor on `/shop?sort=popular#results` follows the English option
- **THEN** the browser navigates to `/en/shop?sort=popular#results`

#### Scenario: No equivalent route

- **WHEN** a visitor on the 404 page follows the other-language option
- **THEN** the browser navigates to that locale's home page

#### Scenario: Stored cookie is ignored

- **WHEN** a visitor with an old `screen-preferences` cookie requests `/`
- **THEN** the Persian page is served and the cookie has no effect

### Requirement: Both locales are first-class

All public interface text, validation/error messages, empty/loading/error states, transactional SMS templates, email-like future adapters (if introduced), admin interface text, content pages, and product publication-required fields MUST use explicit Persian and English translations. V1 MUST NOT silently substitute English for missing Persian or Persian for missing English in publishable content. Code-level fixed-locale product/content fields use explicit `fa` and `en` fields; do not introduce a generic translation table/JSONB framework in v1.

### Requirement: Locale-specific digits and currency labels

When `fa` is active, visible monetary amounts, counts, dates, and displayed phone numbers MUST use Persian digit presentation where appropriate, and all prices MUST carry the localized `تومان` label. When `en` is active, these values MUST use Western digits and all prices MUST carry the explicit `Toman` label. Internal numeric parsing and API schemas remain locale-neutral: money is an integer number of Toman and must not be parsed from localized presentation strings. Phone numbers are validated/stored canonically and formatted only at the presentation boundary.

### Requirement: Calendar systems and timestamps

Persian UI MUST display dates using the Jalali calendar; English UI MUST display dates using the Gregorian calendar. Persist timestamps as UTC instants (`timestamptz`). Use `Asia/Tehran` for business-time rules and configuration such as discount start/end, expiry/deadline presentation, and admin-facing business timestamps; never use the host or browser local timezone as the authoritative business timezone. APIs should return unambiguous ISO timestamps and numeric values, not locale-formatted display strings.

### Requirement: Localized product prices

Product cards MUST display localized “From/از [lowest enabled-size price] Toman/تومان”. A product detail page MUST display the current price for the selected bottle size. All product and order totals use the same locale formatting component/utilities so cards, checkout, wallet history, and order detail do not disagree.

### Requirement: SEO metadata for localized pages

Public equivalent Persian and English pages MUST have correct canonical and `hreflang` annotations according to `.specs/seo-and-performance/spec.md`. Persian default routes are unprefixed; English equivalents use `/en/`. Sitemap entries MUST use canonical URLs only and MUST NOT emit private/account/admin routes.

### Acceptance criteria

- Switching to English from a Persian product page opens the equivalent English page where available and uses Gregorian dates/Western digits/`Toman`.
- Switching to Persian uses Jalali dates/Persian digits/`تومان`.
- A displayed money string is never sent back as the authoritative API amount; API/DB values remain integer Toman.
- The same absolute timestamp is stored once in UTC but shown in the active locale's calendar and the configured business timezone.
- Localized metadata, canonical URLs, and `hreflang` point to the correct route pair.
- A visitor on `/about` who follows the English option lands on `/en/about` with no JavaScript, the sign-in dialog (if open) stays open across the switch, and no language cookie is set or read.
