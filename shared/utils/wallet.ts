import type { WalletLedgerType } from "../schemas/wallet";
import { formatToman } from "./mega-menu";
import type { DigitLocale } from "./locale-digits";

/** The minus of a debit is the real minus sign (U+2212), as the design draws it. */
const MINUS = "−";

export interface SignedAmount {
  sign: "+" | typeof MINUS;
  /** Grouped digits in the locale's script; the unit is the caller's. */
  digits: string;
  /** The direction as text for people who cannot see colour: `increase` or `decrease`. */
  direction: "increase" | "decrease";
}

/** A ledger amount (signed integer Toman) split for display: sign, digits and direction. */
export function signedAmount(amountToman: number, locale: DigitLocale): SignedAmount {
  const credit = amountToman > 0;
  return { sign: credit ? "+" : MINUS, digits: formatToman(Math.abs(amountToman), locale), direction: credit ? "increase" : "decrease" };
}

const TYPE_KEYS: Record<WalletLedgerType, string> = {
  topup_credit: "topupCredit",
  late_topup_credit: "lateTopupCredit",
  order_debit: "orderDebit",
  refund_credit: "refundCredit",
  adjustment: "adjustment",
};

/** The message key (under `profile.wallet.types`) that labels a ledger entry type. */
export const walletTypeKey = (type: WalletLedgerType): string => TYPE_KEYS[type];
