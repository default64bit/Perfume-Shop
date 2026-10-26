// The checkout's discount motion (checkout spec "Motion"; durations approximate and tuned against the
// prototype). Only transform, opacity and colour are animated. The shake is symmetric, so it reads the
// same in right-to-left pages.

/** The code chip pops in: scale about 0.6 to 1.08 to 1. */
export const CHIP_POP_MS = 380;
/** The Discount row slides into the summary. */
export const ROW_SLIDE_MS = 300;
/** The total and the bank amount roll from the old value to the new one. */
export const AMOUNT_ROLL_MS = 600;
/** The total row flashes the success tint once. */
export const TOTAL_FLASH_MS = 900;
/** A rejected code shakes the field. */
export const SHAKE_MS = 420;
export const SHAKE_PX = 6;
/** The field's border turns destructive; the reason slides in. */
export const REJECT_BORDER_MS = 300;
/** Reduced motion: a brief colour ring instead of any movement. */
export const RING_FLASH_MS = 700;

/** Ease-out (cubic): fast at first, settling at the end. */
export const easeOut = (t: number): number => 1 - (1 - t) ** 3;

/** The value an amount shows `t` (0 to 1) of the way from `from` to `to`, always a whole Toman. */
export const rollValue = (from: number, to: number, t: number): number => Math.round(from + (to - from) * easeOut(Math.min(1, Math.max(0, t))));
