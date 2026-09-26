# orders

## Purpose

The single order state machine and the stock reservation rules that follow it. Relocated from constitution 1.0.0 Principle IV.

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

### Requirement: Reserve stock until payment resolves

Stock MUST be reserved (not committed) when an order enters `pending_payment`, and automatically released on `payment_failed`, checkout timeout, or `cancelled`. Reservations MUST carry a TTL (default 15 minutes) and be cleaned up by a scheduled job.

#### Scenario: Payment does not complete

- **WHEN** an order enters `pending_payment` and then hits `payment_failed`, checkout timeout, or `cancelled`
- **THEN** the reserved stock is released, and a reservation older than its TTL is cleaned up by the scheduled job
