/** The result page's reading of an order's payment (checkout spec "Callback, settlement and the result page"). */
export const PAYMENT_OUTCOMES = ["paid", "pending", "not_completed", "under_review", "replaced", "ended"] as const;
export type PaymentOutcome = (typeof PAYMENT_OUTCOMES)[number];

export interface PaymentOutcomeItem {
  perfumeNameFa: string;
  perfumeNameEn: string;
  sizeMl: number;
  quantity: number;
  lineSubtotalToman: number;
}

/**
 * `GET /api/v1/me/orders/{id}/payment-outcome` (owner only). Beyond the outcome and its action flags it
 * carries what the status card folds into "Items · total": the lines, the payable total and how much of
 * it the wallet paid (the rest was paid at the bank).
 */
export interface PaymentOutcomeResponse {
  outcome: PaymentOutcome;
  orderNumber: number;
  deadlineAt: string | null;
  canContinue: boolean;
  canCancel: boolean;
  /** No redirect was used: the provider could not start the payment ("Couldn't start the payment. Nothing was charged."). */
  startFailed: boolean;
  payableTotalToman: number;
  walletToman: number;
  items: PaymentOutcomeItem[];
}
