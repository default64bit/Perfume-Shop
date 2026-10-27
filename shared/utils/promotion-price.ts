/** The promoted price in whole Toman: the list price minus the percentage, rounded down. */
export function unitPriceOf(listToman: number, percentage: number): number {
  return listToman - Math.floor((listToman * percentage) / 100);
}
