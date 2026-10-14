# Spec Delta

## ADDED Requirements

### Requirement: Landing matches Figma Landing Desktop Light

The public landing page MUST follow Figma Landing / Desktop / Light (node `9:2`) section order:

1. Header
2. Hero (dark surface with product carousel)
3. Search band
4. Popular (with category filter tabs)
5. Why this house
6. Choose a note
7. FAQ (Questions)
8. Footer

The page MUST remain usable at mobile width using a derived layout and the Mobile nav. Absence of a full mobile Figma frame MUST NOT block acceptance.

#### Scenario: Visitor opens the landing page

- **WHEN** a visitor opens the landing page
- **THEN** the page shows Header, Hero, Search, Popular, Why this house, Choose a note, FAQ, and Footer in that order

### Requirement: Header uses pill navigation and shadcn actions

The Header MUST match the Figma header chrome: brand mark, primary links in a pill group (at least Home, Shop, About, FAQ), cart control, and Login (or profile when signed in). Interactive controls in the Header MUST use shadcn-vue **Button**, and cart / overflow panels MUST use **Popover** on desktop and **Drawer** on mobile rather than hand-rolled overlays. Locale switching MUST use shadcn-vue **Select** (not a native `<select>`).

#### Scenario: Guest uses Header actions

- **WHEN** a guest opens the landing page
- **THEN** the Header shows brand, pill nav, cart control, and a Login control built from shadcn Button

#### Scenario: Visitor changes locale from Header

- **WHEN** a visitor changes locale via the Header Select
- **THEN** the UI language and document direction update per the internationalization spec

### Requirement: Hero is a dark carousel region

The first content region after the Header MUST be the Hero from Figma `9:2`: dark rounded surface, short eyebrow, headline, supporting sentence, primary CTA (shadcn **Button**), and a horizontal carousel of perfume visuals with previous/next controls. The Hero MUST NOT list the full catalog. When perfumes exist and no admin hero selection is saved, the carousel MAY use newest or popular perfumes.

#### Scenario: Visitor sees the Hero

- **WHEN** a visitor opens the landing page
- **THEN** the first content region after the Header is the dark Hero with headline, CTA, and carousel controls

### Requirement: Popular section with category filters

The landing page MUST include a Popular section titled per Figma copy, with pill filter tabs for women, men, cold, and warm. Choosing a tab MUST show popular perfumes for that category using catalog-browsing rules. Product tiles MUST use the shop ProductCard composition and shadcn **Card** (or an equivalent Card-based ProductCard). A separate best-sellers section on the landing page is not required.

#### Scenario: Visitor filters Popular by category

- **WHEN** a visitor chooses the Women filter on the Popular section and popular perfumes exist for that category
- **THEN** the Popular grid shows those perfumes ordered by the popular-perfumes rules

#### Scenario: Popular is empty

- **WHEN** a visitor views Popular and no matching perfumes exist
- **THEN** an empty state is shown instead of a broken grid

### Requirement: Why this house section

The landing page MUST include a Why this house section with three feature cards matching Figma Why cards (numbered reasons). Each card MUST use shadcn **Card** (via WhyCard or equivalent).

#### Scenario: Visitor reads Why this house

- **WHEN** a visitor views the landing page
- **THEN** three Why cards are shown with title and body copy

### Requirement: Choose a note section

The landing page MUST include a Choose a note section: a cloud of note pills. Selecting a note MUST navigate to or filter the catalog by that note per catalog-browsing rules. Note pills MUST reuse the shop NoteChip / NotePill components.

#### Scenario: Visitor chooses a note

- **WHEN** a visitor activates a note pill on the landing page
- **THEN** the catalog opens filtered to perfumes that carry that note

### Requirement: Footer columns cover shop, visit, account, contact, and social

The Footer MUST match the Figma four-column layout: brand/about blurb; Shop links (women, men, popular, brands); Visit links (notes, FAQ, contact/about); Account links (sign in, orders, wallet). The Footer MUST show how to reach the shop and MUST include social profile links. Links that require auth MUST still be reachable and redirect per authentication rules when the visitor is a guest.

#### Scenario: Visitor opens About from the Footer

- **WHEN** a visitor follows the About (or Visit contact) link in the Footer
- **THEN** the dedicated About page or contact information is shown

#### Scenario: Visitor opens a social profile from the Footer

- **WHEN** a visitor chooses a social link in the Footer
- **THEN** that social profile opens

## MODIFIED Requirements

### Requirement: Landing is public

A visitor MUST be able to open the landing page without an account. Signed-in state MUST only change Header/Footer account affordances (Login vs profile; Account column targets), not whether the landing composition is shown.

#### Scenario: Guest opens the landing page

- **WHEN** a visitor without an authenticated session opens the landing page
- **THEN** the landing page is shown with Login available in the Header

### Requirement: Landing search

Below the Hero, the landing page MUST include a wide search band matching Figma `9:2`. The field MUST use shadcn-vue **Input** through the shop SearchField wrapper. Submitting a query MUST follow catalog-browsing search rules for perfumes and categories.

#### Scenario: Visitor searches from the landing page

- **WHEN** a visitor submits a query in the landing search band
- **THEN** the result follows the catalog search rules for perfumes and categories

### Requirement: FAQ

The landing page MUST include a Questions / FAQ section that answers all of the following:

- what this website is
- how a shopper places an order
- how a shopper tracks an order
- ways a shopper can choose a perfume

The section MUST use shadcn-vue **Accordion** items (via FaqItem).

#### Scenario: Visitor opens the FAQ

- **WHEN** a visitor reads the FAQ section
- **THEN** each of those topics has an answer

#### Scenario: Visitor expands an FAQ item

- **WHEN** a visitor expands an FAQ question
- **THEN** the matching answer is shown

## REMOVED Requirements

### Requirement: Product slider is first

**Reason**: Figma `9:2` uses a dark Hero carousel, not a full-catalog slider, as the first content region.
**Migration**: Implement the Hero carousel requirement; admin-curated slider selection remains deferred until a dedicated Figma control exists.

### Requirement: Landing categories

**Reason**: Category entry on landing is expressed as Popular filter tabs plus Footer Shop links and Header Shop, not a separate categories block.
**Migration**: Use Popular filters and Footer/Header links; catalog-browsing category routes unchanged.

### Requirement: Most popular and best sellers

**Reason**: Figma `9:2` shows one Popular section, not a separate best-sellers block.
**Migration**: Implement Popular with filters; best-sellers ordering remains available via catalog-browsing elsewhere.

### Requirement: About the shop

**Reason**: About entry lives in Header / Footer Visit column linking to the dedicated About page, not a separate landing About section.
**Migration**: Keep the dedicated About page; link from Header and Footer.

### Requirement: Contact

**Reason**: Contact details and entry live in the Footer columns per Figma.
**Migration**: Implement Footer contact/visit content.

### Requirement: Social links

**Reason**: Social links live in the Footer per Figma.
**Migration**: Implement Footer social links.
