# inventory

## Purpose

Variant-level stock for perfume products, including the v1 decant sizes, atomic decrements, and an append-only movement ledger. Relocated from constitution 1.0.0 Principle III. Column-level Prisma models are still to be specified under constitution Principle IX.

## Requirements

### Requirement: Full-bottle and decant variants

Every perfume `Product` MUST decompose into independently stocked `Variant` rows: one `full_bottle` variant (size fixed per product, as sold by the brand) plus five `decant` variants at 10 / 20 / 30 / 50 / 100 ml. Stock for one variant selling out MUST NOT affect the availability of any other variant of the same product.

#### Scenario: One decant size sells out

- **WHEN** the 10 ml decant variant of a product reaches zero stock
- **THEN** the full bottle and the 20, 30, 50, and 100 ml variants of that product stay independently available

### Requirement: Atomic conditional stock mutation

Stock MUST be mutated only through atomic, conditional operations — a single `UPDATE ... SET stock_qty = stock_qty - :qty WHERE stock_qty >= :qty` inside a transaction — never a read-then-write pair in application code.

#### Scenario: Concurrent purchase of the last units

- **WHEN** two checkouts try to take the remaining units of the same variant at the same time
- **THEN** only a mutation whose conditional update matches `stock_qty >= :qty` succeeds, and the other does not oversell

### Requirement: Append-only stock ledger

Every mutation MUST be recorded in an append-only `stock_movements` ledger with a reason code (`reservation`, `commit`, `release`, `admin_adjustment`).

#### Scenario: Stock changes

- **WHEN** stock is reserved, committed, released, or adjusted by an admin
- **THEN** an append-only `stock_movements` row records that reason code

### Requirement: Bulk-to-decant conversion is out of scope for v1

Bulk-to-decant conversion (deriving decant stock from a shared pool of raw ml) is explicitly out of scope for v1 per constitution Principle I, and MUST be introduced only as a dedicated, separately reviewed spec.

#### Scenario: v1 stock is per variant

- **WHEN** v1 inventory is specified or implemented
- **THEN** decant stock is not derived from a shared raw-ml pool
