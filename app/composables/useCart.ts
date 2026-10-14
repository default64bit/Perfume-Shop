export type CartLine = {
  perfumeId: string
  name: string
  bottleSizeMl: number
  quantity: number
  unavailable?: boolean
}

const STORAGE_KEY = 'atrr-cart-v1'
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000

type StoredCart = {
  updatedAt: number
  lines: CartLine[]
}

export function useCart() {
  const lines = useState<CartLine[]>('cart-lines', () => [])
  const hydrated = useState('cart-hydrated', () => false)

  function persist() {
    if (!import.meta.client) return
    const payload: StoredCart = { updatedAt: Date.now(), lines: lines.value }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }

  function hydrate() {
    if (!import.meta.client || hydrated.value) return
    hydrated.value = true
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as StoredCart
      if (Date.now() - parsed.updatedAt > ONE_WEEK_MS) {
        localStorage.removeItem(STORAGE_KEY)
        lines.value = []
        return
      }
      lines.value = parsed.lines ?? []
    } catch {
      lines.value = []
    }
  }

  function addLine(line: Omit<CartLine, 'quantity'> & { quantity?: number }) {
    if (line.unavailable) {
      throw new Error('UNAVAILABLE')
    }
    const existing = lines.value.find(
      l => l.perfumeId === line.perfumeId && l.bottleSizeMl === line.bottleSizeMl,
    )
    if (existing) {
      existing.quantity += line.quantity ?? 1
    } else {
      lines.value.push({ ...line, quantity: line.quantity ?? 1 })
    }
    persist()
  }

  if (import.meta.client) {
    onMounted(hydrate)
  }

  return { lines, hydrated, addLine, persist, hydrate }
}
