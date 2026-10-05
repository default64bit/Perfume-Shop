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
A perfume's standing from how often its page is opened and how often it appears in search.
_Avoid_: trending, favorite

**Best seller**:
A perfume's standing from how many of its bottles were purchased on orders that were paid and not refunded.
_Avoid_: most seller

**Favorite**:
A perfume a logged-in user has saved.
_Avoid_: wishlist, like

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

**Hold**:
The wallet portion set aside for an order while that order is at the Zarinpal gateway. It is not yet a wallet transaction.
_Avoid_: reservation, block

**Discount code**:
A percentage reduction defined by an admin user. A logged-in user can apply a given code to only one order.
_Avoid_: coupon, voucher

**Delivery charge**:
The shop-wide amount an admin user sets for sending an order.
_Avoid_: shipping rate, postage

**Gift wrap**:
Optional wrapping of an order, at a price an admin user sets.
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
