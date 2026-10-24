import { and, eq, gt, isNotNull, like, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { users, walletAccounts } from "../database/schema";
import type { WalletListFilter } from "../../shared/schemas/admin-wallets";

export interface AdminWalletFilters {
  /** An exact phone (`+989...`): matches any user, with or without a wallet row. */
  phoneE164?: string;
  /** `%text%` with LIKE metacharacters escaped, matched against the normalized given and family names of wallet owners. */
  namePattern?: string;
  filter?: WalletListFilter;
}

export interface AdminWalletRecord {
  userId: string;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string;
  disabled: boolean;
  postedBalanceToman: number;
  heldToman: number;
  pendingCount: number;
  lastActivityAt: Date | null;
}

// The persisted names are raw text, so the stored side is normalized in SQL the way
// `normalizeSearchText` normalizes the query: Arabic Yeh/Alef Maksura/Yeh with hamza and Kaf become
// the Persian letters, Persian and Arabic-Indic digits become ASCII, and the zero-width non-joiner,
// tatweel and harakat are dropped (the characters past the replacement string are deleted).
// Latin diacritics are not folded on the stored side.
const FROM_CHARS = "يىئك٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹‌ـًٌٍَُِّْٰٟ";
const TO_CHARS = "ییی" + "ک" + "0123456789" + "0123456789";

/** The searchable full name of a wallet owner. */
const normalizedName = sql`lower(translate(btrim(coalesce(${users.givenName}, '') || ' ' || coalesce(${users.familyName}, '')), ${FROM_CHARS}, ${TO_CHARS}))`;

/**
 * Open reconciliation cases on any of the user's payment intents, plus the user's open top-ups still
 * inside their deadline. `now` is a parameter: the read never runs the expiry, so an open intent past
 * its deadline is simply not counted.
 */
const pendingCountOf = (now: Date): SQL<number> => sql<number>`(
  (SELECT count(*) FROM payment_intents pi
     WHERE pi.user_id = ${users.id} AND pi.kind = 'wallet_topup' AND pi.status = 'open' AND pi.deadline_at > ${now.toISOString()}::timestamptz)
  + (SELECT count(*) FROM payment_reconciliation_cases c
       JOIN payment_intents pi ON pi.id = c.payment_intent_id
       WHERE pi.user_id = ${users.id} AND c.status = 'open')
)::int`;

function where(f: AdminWalletFilters, now: Date): SQL {
  const conditions: (SQL | undefined)[] = [
    // A phone search reaches every user; any other search is among wallet owners only.
    f.phoneE164 ? eq(users.phoneE164, f.phoneE164) : isNotNull(walletAccounts.id),
    !f.phoneE164 && f.namePattern ? like(normalizedName, f.namePattern) : undefined,
    f.filter === "balance" ? gt(walletAccounts.postedBalanceToman, 0) : undefined,
    f.filter === "held" ? gt(walletAccounts.heldTotalToman, 0) : undefined,
    f.filter === "pending" ? sql`${pendingCountOf(now)} > 0` : undefined,
  ];
  return and(...conditions.filter((c): c is SQL => c !== undefined))!;
}

/** Newest wallet activity first, then wallet id; a user with no wallet row (phone search only) has no activity. */
export async function listWallets(db: Executor, filters: AdminWalletFilters, page: { offset: number; limit: number }, now: Date) {
  const condition = where(filters, now);
  const [rows, [count]] = await Promise.all([
    db
      .select({
        userId: users.id,
        givenName: users.givenName,
        familyName: users.familyName,
        phoneE164: users.phoneE164,
        disabled: sql<boolean>`${users.status} = 'disabled'`,
        postedBalanceToman: sql`coalesce(${walletAccounts.postedBalanceToman}, 0)`.mapWith(Number),
        heldToman: sql`coalesce(${walletAccounts.heldTotalToman}, 0)`.mapWith(Number),
        pendingCount: pendingCountOf(now),
        lastActivityAt: walletAccounts.updatedAt,
      })
      .from(users)
      .leftJoin(walletAccounts, eq(walletAccounts.userId, users.id))
      .where(condition)
      .orderBy(sql`${walletAccounts.updatedAt} DESC NULLS LAST`, sql`${walletAccounts.id} DESC NULLS LAST`)
      .limit(page.limit)
      .offset(page.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .leftJoin(walletAccounts, eq(walletAccounts.userId, users.id))
      .where(condition),
  ]);
  return { rows: rows as AdminWalletRecord[], total: count?.total ?? 0 };
}

/** Sums over every wallet row: not narrowed by the search or filter. */
export async function walletTotals(db: Executor): Promise<{ postedToman: number; heldToman: number }> {
  const [row] = await db
    .select({
      postedToman: sql<number>`coalesce(sum(${walletAccounts.postedBalanceToman}), 0)::float8`,
      heldToman: sql<number>`coalesce(sum(${walletAccounts.heldTotalToman}), 0)::float8`,
    })
    .from(walletAccounts);
  return { postedToman: Number(row?.postedToman ?? 0), heldToman: Number(row?.heldToman ?? 0) };
}
