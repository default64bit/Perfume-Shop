# Spec Delta

## ADDED Requirements

### Requirement: Landing matches Figma composition

The landing page MUST follow Figma Landing / Desktop / Light (node `9:2`): Header, Hero, Popular, Why pick us, Notes, FAQ, and Footer, in that order. The page MUST remain usable at mobile width using derived layout and the Mobile nav component.

#### Scenario: Visitor opens the landing page

- **WHEN** a visitor opens the landing page
- **THEN** the page shows Header, Hero, Popular, Why pick us, Notes, FAQ, and Footer in that order

### Requirement: Header covers search and category entry

The Header MUST provide entry to catalog search and to catalog categories (women, men, cold, warm, brand list, and popular perfumes) as specified in catalog-browsing. A separate landing-only search or category section MUST NOT be required when the Header covers that intent.

#### Scenario: Visitor starts a search from the Header

- **WHEN** a visitor submits a query from the Header search
- **THEN** the result follows the catalog search rules for perfumes and categories

#### Scenario: Visitor opens a category from the Header

- **WHEN** a visitor chooses a catalog category from the Header
- **THEN** the catalog opens that category

### Requirement: Hero introduces the shop

The first content region after the Header MUST be the Hero from Figma `9:2`. The Hero MUST NOT be required to list the full catalog.

#### Scenario: Visitor sees the Hero

- **WHEN** a visitor opens the landing page
- **THEN** the first content region after the Header is the Hero

### Requirement: Popular section

The landing page MUST include a Popular section ordered by the popular-perfumes rules in the catalog-browsing spec. A separate best-sellers section on the landing page is not required.

#### Scenario: Visitor reads Popular

- **WHEN** a visitor views the landing page and perfumes exist
- **THEN** the Popular section lists perfumes ordered by the popular-perfumes rules

### Requirement: Why pick us and Notes

The landing page MUST include a Why pick us section and a Notes section matching the Figma components for those regions.

#### Scenario: Visitor reads Why pick us and Notes

- **WHEN** a visitor views the landing page
- **THEN** the Why pick us section and the Notes section are shown

### Requirement: Footer covers contact, social, and about entry

The Footer MUST show how to reach the shop and MUST include the shop's social profile links. The Footer MUST link to the dedicated About page. A separate landing contact or social section MUST NOT be required when the Footer covers that intent.

#### Scenario: Visitor opens a social profile from the Footer

- **WHEN** a visitor chooses a social link in the Footer
- **THEN** that social profile opens

#### Scenario: Visitor opens About from the Footer

- **WHEN** a visitor follows the About link in the Footer
- **THEN** the dedicated About page is shown

## REMOVED Requirements

### Requirement: Product slider is first

**Reason**: Figma Landing / Desktop / Light (`9:2`) uses a Hero, not a product slider, as the first content region.
**Migration**: Use Hero plus Popular; admin-curated slider selection is deferred until a Figma slider exists.

### Requirement: Landing search

**Reason**: Search entry moves to the Header chrome that covers the same catalog search intent.
**Migration**: Implement Header search per the added Header requirement; catalog-browsing search rules unchanged.

### Requirement: Landing categories

**Reason**: Category entry moves to the Header chrome.
**Migration**: Implement Header category links; catalog-browsing category rules unchanged.

### Requirement: Most popular and best sellers

**Reason**: Figma landing shows Popular only; best sellers remain a catalog sort, not a landing section.
**Migration**: Keep most-seller sort in catalog-browsing; landing shows Popular only.

### Requirement: About the shop

**Reason**: About entry moves to the Footer and the dedicated About page; no landing about teaser is required by Figma `9:2`.
**Migration**: Footer About link + dedicated About page (seo-and-performance).

### Requirement: Contact

**Reason**: Contact details live in the Footer in Figma.
**Migration**: Footer contact content.

### Requirement: Social links

**Reason**: Social links live in the Footer in Figma.
**Migration**: Footer social links.

## MODIFIED Requirements

### Requirement: FAQ

The landing page MUST include an FAQ section built from the Figma FAQ item component. The FAQ MUST answer all of the following:

- what this website is
- how a shopper places an order
- how a shopper tracks an order
- ways a shopper can choose a perfume

#### Scenario: Visitor opens the FAQ

- **WHEN** a visitor reads the FAQ section
- **THEN** each of those topics has an answer
