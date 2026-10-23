# Persian copy awaiting owner approval

Persian strings drafted by an agent stay here until the owner signs them off (see README). Remove a
key from this list when it is approved.

## Cart (shop-page slice 15)

- `cart.errors.unavailable`, `cart.errors.max`, `cart.errors.full`, `cart.errors.storage`,
  `cart.errors.sizeMissing`
- `cart.counter`

## Cart dropdown and drawer (shop-page slice 16)

- every key under `cart.dropdown` (`price`, `count`, `size`, `priceChanged`, `reason.*`, `remove`,
  `decrease`, `increase`, `quantity`, `maxHint`, `subtotal`, `checkFailed`, `retry`, `help`)

## Add to cart (shop-page slice 17)

- `shop.perfume.addToCart`

## Profile shell (profile slice 3)

- every key under `profile` (`nav.label`, `sections.*`, `helper.*`, `error.*`, `loading`)

## Shell links (profile slice 4)

- `nav.addresses`

## Account page (profile slice 6)

- every key under `profile.account` (`givenName.*`, `familyName.*`, `phone.*`, `save`, `saved`, `saveFailed`, `errors.*`)
- `auth.signIn.context.account`

## Phone-change dialog (profile slice 8)

- every key under `profile.account.phoneChange` (the dialog reuses the sign-in copy under `auth.signIn` for the code, expired, too-many-attempts and transport states)
