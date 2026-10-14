const codes = new Map<string, number>([
  ['WELCOME10', 10_000],
])

export function defineDiscountCode(code: string, reduction: number) {
  codes.set(code.toUpperCase(), reduction)
}

export function applyDiscountCode(code: string | undefined, payable: number) {
  if (!code) return { payable, reduction: 0, recognized: false }
  const reduction = codes.get(code.toUpperCase())
  if (reduction == null) return { payable, reduction: 0, recognized: false }
  return {
    payable: Math.max(0, payable - reduction),
    reduction,
    recognized: true,
  }
}

export function listDiscountCodes() {
  return [...codes.entries()].map(([code, reduction]) => ({ code, reduction }))
}
