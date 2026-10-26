/** The numbers of a quote the notice compares. */
export interface QuoteFigures {
  payableTotalToman: number;
  walletContributionToman: number;
  gatewayAmountToman: number;
}

export type StaleNotice =
  | { kind: "totalChanged"; totalToman: number }
  | { kind: "timedOut"; totalToman: number }
  | { kind: "walletChanged"; gatewayToman: number }
  | { kind: "walletCovers" };

/**
 * What to tell the shopper when a submit came back `quote_stale` or `quote_expired` with a fresh quote
 * (checkout spec "Stale submit"). The page swaps in the fresh numbers and never resubmits by itself.
 * A different total is the news; when only the wallet split moved, the bank amount is; an expired token
 * that changed nothing says the check merely timed out. A stale token whose visible numbers are the same
 * (the cause was an input the summary does not show) is reported as a changed total, so the shopper
 * still looks again before pressing.
 */
export function staleNotice(shown: QuoteFigures | null, fresh: QuoteFigures, code: "quote_stale" | "quote_expired"): StaleNotice {
  if (!shown || shown.payableTotalToman !== fresh.payableTotalToman) return { kind: "totalChanged", totalToman: fresh.payableTotalToman };
  if (shown.walletContributionToman !== fresh.walletContributionToman || shown.gatewayAmountToman !== fresh.gatewayAmountToman) {
    return fresh.gatewayAmountToman === 0 ? { kind: "walletCovers" } : { kind: "walletChanged", gatewayToman: fresh.gatewayAmountToman };
  }
  return code === "quote_expired" ? { kind: "timedOut", totalToman: fresh.payableTotalToman } : { kind: "totalChanged", totalToman: fresh.payableTotalToman };
}
