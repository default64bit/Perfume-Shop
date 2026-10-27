# Promotions

## Scope

Phase: **v1**. This feature is included in the first release.

Shopper-facing Promotions: the promoted price, the landing Offers section, the catalog `promotion` filter, cart and checkout behaviour with discount codes, and order snapshots. Admin management is specified in `.specs/admin-promotions/spec.md`. The source of the decisions is GitHub issue #305 and the Promotions wayfinder map (#295).

## Purpose

A published perfume can have one winning Promotion, an automatic percentage markdown. Shoppers see the promoted price instead of the list price, can open an offer from the landing page, and cannot stack a discount code on a promoted line. An order remembers the prices and the Promotion that applied.

## Terms

Use `CONTEXT.md`: **Promotion**, **Promoted price**, **List price**, **Discount code**. A perfume with a promoted price is a **promoted item**.

## Requirements

### Requirement: Winning promotion and promoted price

For each published perfume at an evaluation instant, the winning Promotion is the active match with the highest percentage, then the soonest end, then the lowest id. Active means enabled, `starts_at` at or before the instant, and `ends_at` strictly after it, compared in UTC. A Promotion has exactly one target kind and applies to every enabled size. The promoted price of a size is `list - floor(list * percentage / 100)` in whole Toman. One module computes this for every reader and returns the list price, the unit price, and the winner; it never returns a bare number, never reads the clock itself, and caches nothing.

#### Scenario: Two promotions match

- **GIVEN** a published perfume matches a 20% Promotion ending tomorrow and a 30% Promotion ending next week
- **WHEN** a shopper views its price
- **THEN** the 30% Promotion wins and the unit price is the list price minus 30%, rounded down

#### Scenario: Tie on percentage

- **GIVEN** two active 20% Promotions match, and one ends sooner
- **WHEN** the winner is chosen
- **THEN** the one that ends sooner wins, and if the ends are equal the lower id wins

#### Scenario: Window edge

- **GIVEN** a Promotion whose end equals the evaluation instant
- **WHEN** prices are read
- **THEN** that Promotion is not active

### Requirement: Promoted price row

Every surface that shows a price uses one row: the promoted price prominent, the list price struck through, and a small "-N%" pill. Persian uses Persian digits and تومان; English uses Western digits and Toman. The pill is isolated left-to-right. "From" uses the lowest promoted price and strikes that size's list price. An unavailable perfume shows Unavailable and no price. Surfaces: shop cards, landing hero and Popular cards, favorites, search suggestions, the mega menu, the product dialog and page, the cart dropdown, the cart page, the checkout summary, and order details and lists.

#### Scenario: Unavailable perfume

- **GIVEN** a published unavailable perfume has a winning Promotion
- **WHEN** a shopper sees its card
- **THEN** the card shows Unavailable and no price

### Requirement: Catalog prices, filter, and cursor

The price filter, Cheapest, and Most expensive use promoted prices. With a size selected, they use that size. The shop query accepts one `promotion` id, after availability and before sort. It combines with the other filters and means target membership, not "this Promotion is the winner". A malformed id is ignored. An unknown, disabled, scheduled, or ended id is dropped, the URL is rewritten without it, and a dismissible notice says the offer has ended or is not available and that all perfumes are shown. A live filter shows a clearable "Promotion: <title>" chip. Clear all removes it. There is no promotion control in the filter panel.

The catalog cursor carries the evaluation instant of the first batch. Later batches price and sort at that instant. An instant older than ten minutes is re-evaluated at the current time. A cursor from before this change is treated as now.

#### Scenario: Dead promotion link

- **GIVEN** the address names a Promotion that has ended
- **WHEN** the shopper opens the shop
- **THEN** the promotion filter is removed, all perfumes are listed, and the ended-offer notice is shown

### Requirement: Landing Offers

The landing order is hero, Offers, search, Popular, Why us, Notes, FAQ. Offers sits under the hero and is omitted entirely, with no error and no retry, when it fails or when both lists are empty. Search sits under Offers, or under the hero when Offers is omitted.

Offers has a ticker and a banner pair. Each list holds at most 10 active Promotions that have the matching display switch on and for which the catalog would list at least one perfume, ordered by percentage descending, soonest end, then id. A ticker item is the title only and is a link. It scrolls with the reading direction, pauses on hover and focus, has Pause/Play, and under reduced motion is a static wrapped list with no Pause control. The duplicated loop text is hidden from assistive technology. Banners are two equal panels from the `md` breakpoint up and one panel on a smaller screen. Each is a link. An image shows the large percentage, title, and optional subtitle over the image; no image uses a token-coloured panel with the percentage centered. Banners advance every 4 seconds after hydration, pause on hover, focus, touch, a hidden tab, and Pause, and do not autoplay under reduced motion. Previous and Next step one Promotion at a time. A slide change is announced only while autoplay is off. Only the non-empty part renders when just one switch has items. Banner images are lazy and fixed-size. The section hydrates with the page.

#### Scenario: Nothing to advertise

- **WHEN** no Promotion qualifies for either list
- **THEN** the landing has no Offers heading and no reserved space, and search sits under the hero

### Requirement: Cart, quote, and discount codes

The cart stores the unit price from when the line was added. A later increase shows the existing price-changed note in the cart. A drop caused by a Promotion shows the promoted-price row instead. Checkout lists changes in both directions, and pressing submit confirms the total on screen. Stored cart prices are never rewritten by a quote; the ordered lines are removed on success.

A discount code applies only to non-promoted lines. Its amount is that subtotal times the code percentage, rounded down, and its minimum uses that subtotal. Check order adds "no eligible items" before the minimum. An all-promoted cart returns that stable error inside the quote and creates no reservation. The quote tells the shopper, in English (Persian drafted for native review): a hint under the code field while any line is promoted ("Items already on promotion are excluded from discount codes."); a per-line label "Promotion applied · code not applicable"; after apply, the percentage, "applied to N of M products", and the qualifying subtotal; and when all lines are promoted, "This code can't be used: every item in your cart is already on promotion." N and M count lines, not bottles. The hint exists only on checkout.

Totals, top to bottom: Merchandise at list prices, Promotions, Discount code, Gift wrap, Delivery, Total. The Promotions row is hidden when nothing is promoted. "You saved" (promotion savings plus the code) appears under the total only when above zero. Free delivery qualifies on merchandise after promotions, minus the code, against the threshold.

The quote fingerprint binds each line's perfume, size, quantity, unit price, list unit price, promotion id, and percentage. Titles are not bound. A mismatch on placement returns `409 quote_stale` with a fresh quote. Order creation snapshots from its own evaluation inside the transaction.

Wallet split, gateway limits, the 1,000 Toman bank minimum, holds, discount reservation, and wallet-only settlement are unchanged.

#### Scenario: Code on a mixed cart

- **GIVEN** one line is promoted and one is not, and the code is 10% with no minimum
- **WHEN** the shopper applies the code
- **THEN** only the non-promoted line is reduced, and the message counts 1 of 2 products

#### Scenario: All lines promoted

- **GIVEN** every checkout line is promoted
- **WHEN** the shopper applies a code
- **THEN** the quote reports no eligible items, no reservation is created, and the shopper is not told the code is below its minimum

### Requirement: Order snapshots

Each order line keeps the price paid as its unit price and also stores the list unit price, the Promotion id when one applied, both titles, and the percentage. With a Promotion, list minus unit equals the rounded saving; without one, list equals unit. The order merchandise subtotal stays the post-promotion subtotal. The order also stores the list subtotal and the promotion savings, and their difference is the merchandise subtotal. The discount qualifying subtotal is the non-promoted lines only. Later edits to the Promotion do not change the order. A refund remains the payable total.

Existing orders are backfilled losslessly: list price equals the price paid, savings are zero, and promotion columns are null.

#### Scenario: Promotion edited after purchase

- **GIVEN** an order line snapshotted a 20% Promotion
- **WHEN** an admin changes that Promotion to 40%
- **THEN** the order line still shows 20% and the original prices

### Requirement: Cache and SEO

Public pages are not purged when a Promotion is saved. Shoppers may see a public price about a minute late. Cart, cart-check, and checkout are authoritative. Product structured data uses the promoted low and high prices. There is no price-valid-until and no sale markup. Titles and descriptions do not mention a percentage. The sitemap is unchanged. A shop URL with a query, including `promotion`, stays noindex with the plain shop canonical.

## Out of scope

Combining target kinds, per-size or fixed-amount Promotions, stacking Promotions, repeating schedules, per-user Promotions, analytics, manual ordering of Offers, and a page builder. Admin screens are in `.specs/admin-promotions/spec.md`.
