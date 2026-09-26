# inventory

## Purpose

Perfume stock in millilitres and a count for each offered bottle size. A purchase reduces both. Admins with permission can add or subtract stock, and shoppers see the result. Product fields live in the products spec.

## Requirements

### Requirement: Perfume stock and bottle counts

Every perfume MUST have a stock measured in millilitres. Every offered bottle size of that perfume MUST have its own stock count. The standard sizes are 10, 20, 30, 50, and 100 ml, plus any size added under the products spec.

#### Scenario: Perfume is offered in two sizes

- **WHEN** a perfume is offered in 10 ml and 50 ml
- **THEN** the perfume has one millilitre balance and a separate count for each of those sizes

### Requirement: Out-of-stock bottles cannot be selected

A bottle size MUST NOT be selectable when its count is zero or the perfume's millilitre stock is less than that bottle's volume. A perfume MUST be out of stock when no offered bottle size can be selected.

#### Scenario: A size count reaches zero

- **WHEN** the 10 ml count for a perfume is zero and the 50 ml count is above zero and the perfume has at least 50 ml
- **THEN** shoppers cannot select 10 ml and can still select 50 ml

#### Scenario: Perfume millilitres cannot fill a size

- **WHEN** a size still has a count above zero but the perfume has fewer millilitres than that size
- **THEN** shoppers cannot select that size

#### Scenario: No size can be selected

- **WHEN** every offered size has a count of zero or needs more millilitres than the perfume has
- **THEN** the perfume is out of stock and no bottle can be selected

### Requirement: A purchase reduces both stocks

Buying a bottle MUST reduce that bottle's count by one and MUST reduce the perfume's millilitre stock by that bottle's volume. Both reductions MUST happen in one transaction. If either stock is insufficient, neither reduction MUST be applied.

#### Scenario: Shopper buys a 30 ml bottle

- **WHEN** a shopper buys one 30 ml bottle and that size has a count of at least one and the perfume has at least 30 ml
- **THEN** that size's count decreases by one and the perfume's millilitre stock decreases by 30

#### Scenario: Two purchases compete for the last bottle

- **WHEN** two purchases try to take the last count of the same size, or the last sufficient millilitres, at the same time
- **THEN** only one purchase reduces both stocks, and the other does not oversell

### Requirement: Atomic conditional stock mutation

Stock MUST be mutated only through atomic, conditional operations inside a transaction — never a read-then-write pair in application code. A bottle decrement MUST match `count >= 1`. A perfume decrement MUST match `millilitres >= volume`.

#### Scenario: Conditional update fails

- **WHEN** a decrement runs and the bottle count is already zero or the millilitre stock is below the bottle volume
- **THEN** that decrement changes nothing

### Requirement: Append-only stock ledger

Every mutation MUST be recorded in an append-only `stock_movements` ledger with a reason code (`reservation`, `commit`, `release`, `admin_adjustment`). A purchase MUST record the bottle-count change and the millilitre change.

#### Scenario: Stock changes

- **WHEN** stock is reserved, committed, released, or adjusted by an admin
- **THEN** an append-only `stock_movements` row records that reason code

### Requirement: Admins adjust stock

An admin who has the corresponding permission MUST be able to add to or subtract from a perfume's millilitre stock and from a bottle size's count. A subtraction MUST NOT drive either balance below zero. The shop catalog MUST show the updated balances on the next read.

#### Scenario: Permitted admin adds stock

- **WHEN** an admin with the stock permission adds millilitres or bottle count
- **THEN** that balance increases and the next shopper read shows the new balance

#### Scenario: Permitted admin subtracts stock

- **WHEN** an admin with the stock permission subtracts an amount that the balance can cover
- **THEN** that balance decreases by that amount

#### Scenario: Subtraction would go below zero

- **WHEN** an admin subtracts more than the current millilitres or bottle count
- **THEN** the balance is left unchanged
