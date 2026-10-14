import { getPerfumeBySlug, highestPrice, listCatalog, lowestPrice } from '../../../utils/catalog'

export default defineEventHandler((event) => {
  const query = getQuery(event)
  const q = String(query.q ?? '').trim().toLowerCase()
  const availability = String(query.availability ?? 'all')
  const category = String(query.category ?? '')
  const note = String(query.note ?? '').trim().toLowerCase()
  const sort = String(query.sort ?? 'newest')
  const min = query.min != null ? Number(query.min) : null
  const max = query.max != null ? Number(query.max) : null
  const slug = query.slug ? String(query.slug) : null

  if (slug) {
    const perfume = getPerfumeBySlug(slug)
    if (!perfume) throw createError({ statusCode: 404, statusMessage: 'Not found' })
    return perfume
  }

  let list = listCatalog()

  if (q) {
    list = list.filter(p =>
      p.nameFa.includes(q)
      || p.nameEn.toLowerCase().includes(q)
      || p.brand.toLowerCase().includes(q)
      || ['women', 'men', 'cold', 'warm', 'brand', 'popular'].some(c => c.includes(q)),
    )
  }

  if (availability === 'available') list = list.filter(p => !p.unavailable)
  if (availability === 'unavailable') list = list.filter(p => p.unavailable)

  if (category === 'women') list = list.filter(p => p.gender === 'women' || p.gender === 'both')
  if (category === 'men') list = list.filter(p => p.gender === 'men' || p.gender === 'both')
  if (category === 'cold') list = list.filter(p => p.scentClass === 'cold')
  if (category === 'warm') list = list.filter(p => p.scentClass === 'warm')
  if (category === 'popular') {
    list = [...list].sort((a, b) => b.favoriteCount - a.favoriteCount || b.createdAt.localeCompare(a.createdAt))
  }

  if (note) {
    list = list.filter(p => p.notes.some(n => n.toLowerCase() === note || n.toLowerCase().includes(note)))
  }

  if (min != null && !Number.isNaN(min)) {
    list = list.filter(p => Object.values(p.prices).some(price => price >= min))
  }
  if (max != null && !Number.isNaN(max)) {
    list = list.filter(p => Object.values(p.prices).some(price => price <= max))
  }

  list = [...list].sort((a, b) => {
    switch (sort) {
      case 'oldest': return a.createdAt.localeCompare(b.createdAt)
      case 'cheapest': return lowestPrice(a) - lowestPrice(b)
      case 'expensive': return highestPrice(b) - highestPrice(a)
      case 'seller': return b.orderCount - a.orderCount || b.createdAt.localeCompare(a.createdAt)
      case 'suggested': return b.favoriteCount - a.favoriteCount || b.createdAt.localeCompare(a.createdAt)
      default: return b.createdAt.localeCompare(a.createdAt)
    }
  })

  return { items: list, total: list.length }
})
