# orders

## Purpose

The single order state machine, plus the contact, address, discount code, and gift-wrap fields collected when an order is placed. An order does not reserve or release stock. Relocated from constitution 1.0.0 Principle IV; stock reservation was removed in constitution 3.0.0.

## Requirements

### Requirement: Central order state machine

Orders MUST move through one centrally defined state machine:

```
pending_payment → paid → processing → shipped → delivered
       ↓
 payment_failed    (branches: cancelled, refunded)
```

All transitions MUST happen through a single server-side function — never direct database writes from multiple call sites.

#### Scenario: Order advances

- **WHEN** an order changes state
- **THEN** the change goes through the single server-side transition function and lands on a state in that machine

### Requirement: Orders do not reserve stock

Entering or leaving any order state, including `pending_payment`, `payment_failed`, and `cancelled`, MUST NOT reserve, commit, or release stock.

#### Scenario: Payment does not complete

- **WHEN** an order enters `pending_payment` and then hits `payment_failed` or `cancelled`
- **THEN** no stock is reserved or released

### Requirement: Order contact

Placing an order MUST collect the shopper's given name, family name, and phone number. It MUST also offer a telephone number, which the shopper MAY omit. An order MUST NOT be placed while a required contact field is missing. The telephone number is optional.

#### Scenario: Required contact field is missing

- **WHEN** a shopper submits an order without a given name, family name, or phone number
- **THEN** the order is not placed

#### Scenario: Telephone is omitted

- **WHEN** a shopper submits an order with a given name, family name, and phone number, and leaves the telephone number empty
- **THEN** the missing telephone number does not block the order

### Requirement: An address is created, then selected

An address is created and saved on the logged-in user before checkout can use it. Creating an address MUST collect a state, a city, a postal code, and an address. Checkout MUST NOT ask the shopper to type those fields. Checkout MUST list that user's saved addresses and the shopper MUST select one. Checkout MUST include an add control that opens the form for a new address. An order MUST NOT be placed until one saved address is selected. One saved address is the default, and checkout selects that address when the user has one.

#### Scenario: Shopper selects a saved address

- **WHEN** a shopper selects one of their saved addresses and places the order
- **THEN** the order uses that address

#### Scenario: Shopper has not selected an address

- **WHEN** a shopper submits an order without a selected address
- **THEN** the order is not placed

#### Scenario: Shopper adds an address from checkout

- **WHEN** a shopper uses the add control at checkout
- **THEN** the form for a new address opens, and the address is saved only after state, city, postal code, and address are given

### Requirement: Discount code

The order form MUST include a discount code field. The shopper MAY leave it empty. An empty or unrecognized code MUST NOT change the payable amount. A recognized code MUST be stored on the order and MUST reduce the payable amount by the reduction that code defines. The amount sent to the payment provider MUST be that reduced payable amount.

#### Scenario: Recognized code is applied

- **WHEN** a shopper submits a discount code the shop recognizes
- **THEN** the order stores that code and the payable amount is reduced by the reduction that code defines

#### Scenario: Code is empty or unrecognized

- **WHEN** a shopper leaves the discount code empty or submits a code the shop does not recognize
- **THEN** the payable amount is unchanged

### Requirement: Admins define discount codes

An admin who has the corresponding permission MUST be able to add a discount code and the reduction it defines.

#### Scenario: Permitted admin adds a code

- **WHEN** an admin with the corresponding permission adds a discount code and the reduction it defines
- **THEN** a shopper can use that code on an order

### Requirement: Gift wrap

The order form MUST ask whether the order is gift wrapped. The shopper MUST choose yes or no. The choice MUST be stored on the order. The choice MUST NOT by itself change the payable amount.

#### Scenario: Shopper requests gift wrap

- **WHEN** a shopper chooses gift wrap and places the order
- **THEN** the order records that it is gift wrapped

#### Scenario: Shopper declines gift wrap

- **WHEN** a shopper chooses not to gift wrap and places the order
- **THEN** the order records that it is not gift wrapped
