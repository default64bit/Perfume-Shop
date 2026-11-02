/**
 * The top-up amount limits the server enforces and the wallet read reports (wallet spec, payments
 * spec). They are the Zarinpal adapter's declared `minAmountToman` and `maxAmountToman`, not shop
 * settings; the adapter reads these two values so there is one source.
 */
export const TOPUP_LIMITS = { minToman: 1_000, maxToman: 100_000_000 } as const;

/** A payment's first deadline, in minutes after it was created (payments spec: the single shared rule for orders and top-ups). */
export const PAYMENT_BASE_MINUTES = 15;
/** Every shopper-initiated redirect, the first included, extends the deadline by this many minutes. */
export const PAYMENT_REDIRECT_EXTENSION_MINUTES = 10;
/** The most shopper-initiated redirects one order payment or top-up may use. */
export const PAYMENT_MAX_REDIRECTS = 3;
/** A user may have at most this many open top-ups at once (wallet spec; inferred default, unapproved). */
export const TOPUP_OPEN_LIMIT = 3;
/** A user may create at most this many top-ups per rolling hour (wallet spec; inferred default, unapproved). */
export const TOPUP_CREATIONS_PER_HOUR = 10;
/**
 * An intent is not expired while its current attempt's verification was taken less than this long ago
 * and has no recorded outcome: the single verification is still in flight (the adapter's own timeout
 * is 10 seconds), and expiring under it would turn an on-time payment into a late one (inferred
 * default, unapproved).
 */
export const VERIFICATION_GRACE_SECONDS = 120;
/** A shopper may have at most this many `pending_payment` orders at once (orders spec "Open-order limits"). */
export const CHECKOUT_OPEN_ORDER_LIMIT = 3;
/** A shopper may create at most this many orders per rolling hour (orders spec "Open-order limits"). */
export const CHECKOUT_ORDERS_PER_HOUR = 10;
