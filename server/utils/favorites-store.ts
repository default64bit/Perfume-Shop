const favorites = new Map<string, Set<string>>()

export function listFavorites(phone: string) {
  return [...(favorites.get(phone) ?? new Set())]
}

export function addFavorite(phone: string, perfumeSlug: string) {
  const set = favorites.get(phone) ?? new Set<string>()
  set.add(perfumeSlug)
  favorites.set(phone, set)
  return listFavorites(phone)
}

export function removeFavorite(phone: string, perfumeSlug: string) {
  const set = favorites.get(phone) ?? new Set<string>()
  set.delete(perfumeSlug)
  favorites.set(phone, set)
  return listFavorites(phone)
}
