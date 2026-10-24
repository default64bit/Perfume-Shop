import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminReviewItem, AdminReviewList, AdminReviewListQuery } from "../../shared/schemas/admin-reviews";
import { normalizeIranianMobile } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-reviews.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, invalidTransition, ownReview } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import type { AdminActor } from "./authorization";

export interface AdminReviewDeps {
  db: Db;
}

export type ReviewAction = "verify" | "reject" | "hide";

const fullName = (givenName: string | null, familyName: string | null) => [givenName, familyName].map((part) => part?.trim()).filter(Boolean).join(" ") || null;

function toItem(row: repository.AdminReviewRecord): AdminReviewItem {
  return {
    id: row.id,
    status: row.status,
    ranking: row.ranking,
    body: row.body,
    buyer: row.buyer,
    createdAt: row.createdAt.toISOString(),
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    moderatedAt: row.moderatedAt?.toISOString() ?? null,
    moderationReason: row.moderationReason,
    perfume: { id: row.perfumeId, name: { fa: row.perfumeNameFa, en: row.perfumeNameEn }, status: row.perfumeStatus },
    author: {
      id: row.authorId,
      givenName: row.authorGivenName,
      familyName: row.authorFamilyName,
      phoneE164: row.authorPhoneE164,
      disabled: row.authorDisabled,
    },
    moderator: row.moderatorId ? { id: row.moderatorId, name: fullName(row.moderatorGivenName, row.moderatorFamilyName) } : null,
    ownReview: row.ownReview,
  };
}

/**
 * The search box is one field with two meanings (admin-reviews spec): text that is an Iranian mobile
 * number is an exact author-phone match; anything else is a normalized contains-match on the
 * perfume's search text. There is no author-name search.
 */
export function classifySearch(q: string | undefined): { phoneE164?: string; pattern?: string } {
  if (!q) return {};
  const phoneE164 = normalizeIranianMobile(q);
  if (phoneE164) return { phoneE164 };
  const normalized = normalizeSearchText(q);
  return normalized ? { pattern: containsPattern(normalized) } : {};
}

/** One tab of the moderation queue (admin-reviews spec), 20 per page, with the real pending count. */
export async function listAdminReviews({ db }: AdminReviewDeps, actorId: string, query: AdminReviewListQuery): Promise<AdminReviewList> {
  const [{ rows, total }, pendingCount] = await Promise.all([
    repository.listReviews(db, actorId, { status: query.status, ranking: query.ranking, ...classifySearch(query.q) }, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE }),
    repository.countPendingReviews(db),
  ]);
  return { items: rows.map(toItem), total, page: query.page, pageSize: ADMIN_PAGE_SIZE, pendingCount };
}

/** One review, for a deep link; an unknown id is a 404. */
export async function getAdminReview({ db }: AdminReviewDeps, actorId: string, id: string): Promise<AdminReviewItem> {
  const row = await repository.findReview(db, actorId, id);
  if (!row) throw new DomainError(404, "Not Found", "not_found");
  return toItem(row);
}

/** The only three transitions (admin-reviews spec); `rejected` and `hidden` are final. */
const TRANSITIONS = {
  verify: { from: "pending", to: "verified", reason: false },
  reject: { from: "pending", to: "rejected", reason: true },
  hide: { from: "verified", to: "hidden", reason: true },
} as const;

/**
 * Verify, reject or hide one review in one transaction: lock the row, check the author is not the
 * actor and the transition is allowed, write the latest moderation, and write the audit event
 * (`review.<action>`, the reason in its column, never the review text). A concurrent decision on the
 * same review waits for the lock and then fails `409 invalid_transition`.
 */
export async function moderateReview(
  { db }: AdminReviewDeps,
  actor: AdminActor,
  context: AuditContext,
  id: string,
  action: ReviewAction,
  reason?: string,
): Promise<AdminReviewItem> {
  const rule = TRANSITIONS[action];
  return auditedTransaction(db, context, async (tx) => {
    const locked = await repository.lockReview(tx, id);
    if (!locked) throw new DomainError(404, "Not Found", "not_found");
    if (locked.userId === actor.userId) throw ownReview();
    if (locked.status !== rule.from) throw invalidTransition();
    const now = new Date();
    await repository.applyModeration(tx, id, {
      status: rule.to,
      moderatedBy: actor.userId,
      at: now,
      ...(rule.reason ? { reason } : {}),
      ...(action === "verify" ? { verifiedAt: now } : {}),
    });
    const row = await repository.findReview(tx, actor.userId, id);
    return {
      result: toItem(row!),
      audit: {
        action: `review.${action}`,
        entityType: "review",
        entityId: id,
        ...(rule.reason ? { reason } : {}),
        changeSummary: { perfumeId: locked.perfumeId, authorId: locked.userId, ranking: locked.ranking, from: rule.from, to: rule.to },
      },
    };
  });
}
