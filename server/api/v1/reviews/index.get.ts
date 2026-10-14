import { averageRanking, getReviewStore, listVerifiedReviews } from '../../../utils/reviews-store'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const slug = String(query.perfumeSlug ?? '')
  const session = await getUserSession(event).catch(() => null)
  const phone = (session?.user as { phone?: string } | undefined)?.phone

  const pendingForAuthor = phone
    ? getReviewStore().find(r =>
      r.perfumeSlug === slug
      && r.authorPhone === phone
      && r.status === 'pending',
    ) ?? null
    : null

  return {
    reviews: listVerifiedReviews(slug),
    average: averageRanking(slug),
    pendingForAuthor,
  }
})
