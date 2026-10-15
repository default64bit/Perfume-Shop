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
The shop's unit of money.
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
The shop-wide amount an admin user sets for sending an order.
_Avoid_: shipping rate, postage

**Gift wrap**:
Optional wrapping of an order. Whether it is free, fixed-price, or conditionally priced is still an open product decision; do not calculate a fee until the decision log resolves it.
_Avoid_: packaging fee

## Orders

**Address**:
A delivery place saved on a logged-in user. One of their addresses is the default.
_Avoid_: shipping address

**Recipient**:
The person an order is sent to. The recipient may be someone other than the logged-in user.
_Avoid_: buyer, customer

**Order**:
A logged-in user's purchase of bottles for one recipient and one address.
_Avoid_: purchase, checkout
