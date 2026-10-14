import { computeBuyerMark } from './buyer-mark'

export type ReviewRow = {
  id: string
  perfumeSlug: string
  ranking: number
  text: string
  status: 'pending' | 'verified' | 'rejected'
  authorPhone: string
  authorOrderStates: string[]
}

const reviews: ReviewRow[] = []

export function getReviewStore() {
  return reviews
}

export function listVerifiedReviews(slug: string) {
  return reviews
    .filter(r => r.perfumeSlug === slug && r.status === 'verified')
    .map(r => ({
      id: r.id,
      ranking: r.ranking,
      text: r.text,
      buyer: computeBuyerMark(
        r.authorOrderStates.some(s =>
          ['paid', 'processing', 'shipped', 'delivered', 'refunded'].includes(s),
        ),
      ),
    }))
}

export function averageRanking(slug: string) {
  const verified = listVerifiedReviews(slug)
  if (!verified.length) return null
  return verified.reduce((sum, r) => sum + r.ranking, 0) / verified.length
}
