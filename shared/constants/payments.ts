/**
 * The top-up amount limits the server enforces and the wallet read reports (wallet spec, payments
 * spec). They are the Zarinpal adapter's declared `minAmountToman` and `maxAmountToman`, not shop
 * settings; the adapter reads these two values so there is one source.
 */
export const TOPUP_LIMITS = { minToman: 1_000, maxToman: 100_000_000 } as const;
