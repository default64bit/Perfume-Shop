# Perfume Shop

The language of the shop: who is present, what is sold, and how money and delivery are named.

## People

**Guest**:
A person with no session.
_Avoid_: viewer, visitor

**Logged-in user**:
A person with a session. An admin user is a logged-in user.
_Avoid_: shopper, customer, normal user, buyer

**Admin user**:
A logged-in user who can open the admin panel.
_Avoid_: staff

## Catalog

**Perfume**:
A fragrance in the catalog. Its bottle size is not part of the perfume.
_Avoid_: product

**Bottle**:
One perfume in one bottle size. The cart holds bottles, each with a quantity.
_Avoid_: SKU, variant, line item

**Brand**:
A house defined by an admin user. A perfume belongs to one brand. A brand has a name and an icon.
_Avoid_: designer, label

**Note**:
A scent impression defined by an admin user, with a name and an icon. A perfume has many notes.
_Avoid_: accord, ingredient

**Popular**:
A perfume's standing based on page views and appearances in search. The time window, weighting, bot filtering, and tie-break rules still need a product decision.
_Avoid_: trending, favorite

**Best seller**:
A perfume's standing from the number of bottles purchased on orders that were paid and not refunded. This is a bottle quantity metric, not merely the number of orders containing the perfume.
_Avoid_: most seller

**Favorite**:
A perfume a logged-in user has saved.
_Avoid_: wishlist, like

**Suggested**:
A perfume's standing based on how often logged-in users have saved it as a favorite. This is distinct from Popular and Best seller.
_Avoid_: recommended (unless recommendation logic is separately defined)

**Unavailable**:
A perfume an admin user has withdrawn from purchase. It is not a stock count.
_Avoid_: out of stock

**Review**:
A logged-in user's ranking and text about one perfume. It stays hidden until an admin user verifies it.
_Avoid_: rating, comment, testimonial

**Ranking**:
A whole number from 1 to 5 on a review.
_Avoid_: score, stars, rating

**Average ranking**:
The mean of a perfume's verified rankings, shown as five stars.
_Avoid_: score, rating

## Money and delivery

**Toman**:
The shop's unit of money. V1 sells and delivers within Iran only. Money is stored and calculated as integer Toman values.
_Avoid_: Rial

**Wallet**:
The Toman balance held for a logged-in user.
_Avoid_: credit, account balance

**Wallet transaction**:
A recorded increase or decrease of a wallet, with a direction and a reason.
_Avoid_: split payment, partial payment

**Payment**:
The settlement of an order's full payable amount in one moment. It may use the wallet, Zarinpal, or both together.
_Avoid_: split payment, partial payment

**Wallet hold**:
The wallet portion set aside for a pending order before/during its Zarinpal payment attempt. It is not a posted wallet transaction, but it reduces funds available for another order. A failed gateway attempt leaves the order in `pending_payment`, keeps the posted balance unchanged, and leaves the hold active. Release behavior when an order expires or is cancelled remains an open product decision.
_Avoid_: inventory reservation, stock reservation

**Discount code**:
A percentage reduction defined by an admin user. A logged-in user can apply a given code to only one order.
_Avoid_: coupon, voucher

**Delivery charge**:
The amount charged for delivery and stored on an order. An admin user configures the charge. Whether v1 uses one shop-wide fee or region-dependent fees is still open in `.specs/decision-log.md`.
_Avoid_: shipping rate, postage

**Gift wrap**:
Optional paid wrapping of an order. An authorized admin configures the fee, and the fee is added to the order total when selected. The exact fee is snapshotted on the order. Discount applicability to this fee follows the still-open discount policy.
_Avoid_: packaging fee

## Orders

**Address**:
An Iranian delivery place saved on a logged-in user. It includes province, city, postal code, and full address text. One of the user's addresses is the default. An order stores a snapshot of its selected address. The precise postal-code validation and recipient-phone field placement are tracked in `.specs/decision-log.md`.
_Avoid_: shipping address

**Recipient**:
The person an order is sent to. The recipient may be someone other than the logged-in user.
_Avoid_: buyer, customer

**Order**:
A logged-in user's purchase of bottles for one recipient and one address.
_Avoid_: purchase, checkout

## UI and design system

**Admin surface**: The administrator-facing UI. It uses the default shadcn-vue visual
contract and base components.
_Avoid_: storefront theme, branded theme

**Storefront surface**: The customer-facing shop UI. It uses the Figma-derived design
system and its isolated tokens for light and dark modes.
_Avoid_: admin theme

**shadcn primitive**: A reusable base component in `app/components/ui/`, generally built
on Reka UI where interactive behavior is needed. It provides shared semantics, keyboard
interaction, and accessibility behavior.
_Avoid_: copied component, custom clone

**Design-system component**: A Figma-aligned reusable storefront component in
`app/components/design-system/` composed from existing primitives and shared tokens.
_Avoid_: forked primitive

**Design token**: A named shared visual value/role extracted from Figma and represented by
a canonical CSS custom property with a Tailwind CSS v4 theme mapping. The literal value is
owned in one place; theme aliases do not duplicate it.
_Avoid_: scattered style literal
