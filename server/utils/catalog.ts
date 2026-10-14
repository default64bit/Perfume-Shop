export type CatalogPerfume = {
  id: string
  slug: string
  nameFa: string
  nameEn: string
  brand: string
  description: string
  prices: Record<number, number>
  unavailable: boolean
  gender: 'women' | 'men' | 'both'
  scentClass: 'cold' | 'warm'
  favoriteCount: number
  orderCount: number
  createdAt: string
  imageUrl?: string
  notes: string[]
}

const catalog: CatalogPerfume[] = [
  {
    id: 'p1',
    slug: 'memory-01',
    nameFa: 'خاطره یک',
    nameEn: 'Memory One',
    brand: 'Atrr',
    description: 'A quiet cedar opening with a soft musk dry-down.',
    prices: { 10: 280000, 20: 480000, 30: 720000, 50: 1200000, 100: 2100000 },
    unavailable: false,
    gender: 'both',
    scentClass: 'warm',
    favoriteCount: 12,
    orderCount: 40,
    createdAt: '2026-03-01',
    notes: ['cedar', 'musk', 'vanilla'],
  },
  {
    id: 'p2',
    slug: 'memory-02',
    nameFa: 'خاطره دو',
    nameEn: 'Memory Two',
    brand: 'Atrr',
    description: 'Bright bergamot with a cool finish.',
    prices: { 10: 300000, 20: 520000, 30: 780000, 50: 1450000, 100: 2400000 },
    unavailable: true,
    gender: 'women',
    scentClass: 'cold',
    favoriteCount: 8,
    orderCount: 12,
    createdAt: '2026-02-01',
    notes: ['bergamot', 'rose', 'lemon'],
  },
  {
    id: 'p3',
    slug: 'memory-03',
    nameFa: 'خاطره سه',
    nameEn: 'Memory Three',
    brand: 'Atrr',
    description: 'Amber warmth for evening.',
    prices: { 10: 250000, 20: 420000, 30: 640000, 50: 980000, 100: 1800000 },
    unavailable: false,
    gender: 'men',
    scentClass: 'warm',
    favoriteCount: 20,
    orderCount: 55,
    createdAt: '2026-01-01',
    notes: ['oud', 'mint', 'cedar'],
  },
  {
    id: 'p4',
    slug: 'bergamot-hour',
    nameFa: 'ساعت برگاموت',
    nameEn: 'Bergamot Hour',
    brand: 'Atrr',
    description: 'Citrus light for daytime.',
    prices: { 10: 180000, 20: 310000, 30: 450000, 50: 310000, 100: 900000 },
    unavailable: false,
    gender: 'women',
    scentClass: 'cold',
    favoriteCount: 30,
    orderCount: 70,
    createdAt: '2026-04-01',
    notes: ['bergamot', 'lemon', 'mint'],
  },
  {
    id: 'p5',
    slug: 'rose-water',
    nameFa: 'گلاب',
    nameEn: 'Rose Water',
    brand: 'Atrr',
    description: 'Soft rose with clean musk.',
    prices: { 10: 200000, 20: 340000, 30: 500000, 50: 880000, 100: 1600000 },
    unavailable: false,
    gender: 'women',
    scentClass: 'cold',
    favoriteCount: 18,
    orderCount: 33,
    createdAt: '2026-03-15',
    notes: ['rose', 'musk'],
  },
  {
    id: 'p6',
    slug: 'night-oud',
    nameFa: 'عود شب',
    nameEn: 'Night Oud',
    brand: 'Atrr',
    description: 'Deep oud for evenings.',
    prices: { 10: 320000, 20: 560000, 30: 820000, 50: 1500000, 100: 2600000 },
    unavailable: false,
    gender: 'men',
    scentClass: 'warm',
    favoriteCount: 25,
    orderCount: 48,
    createdAt: '2026-02-20',
    notes: ['oud', 'vanilla', 'cedar'],
  },
]

export function listCatalog() {
  return catalog.map(p => ({ ...p }))
}

export function getPerfumeBySlug(slug: string) {
  return catalog.find(p => p.slug === slug) ?? null
}

export function setPerfumeUnavailable(id: string, unavailable: boolean) {
  const perfume = catalog.find(p => p.id === id || p.slug === id)
  if (!perfume) return null
  perfume.unavailable = unavailable
  return { ...perfume }
}

export function lowestPrice(p: CatalogPerfume) {
  return Math.min(...Object.values(p.prices))
}

export function highestPrice(p: CatalogPerfume) {
  return Math.max(...Object.values(p.prices))
}
