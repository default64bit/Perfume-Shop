import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminOrderList, AdminOrderListItem, AdminOrderListQuery, OrderPaymentSource, OrderRowFlag } from "../../shared/schemas/admin-orders";
import { parseOrderNumberQuery } from "../../shared/utils/order-list-url";
import { normalizeDigits, normalizeIranianMobile } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import { joinInstant } from "../../shared/utils/tehran-time";
import * as repository from "../repositories/admin-orders.repository";
import { containsPattern } from "../repositories/search.repository";

export interface AdminOrdersDeps {
  db: Db;
}

/**
 * The one search box has three meanings, tried in this order (admin-orders spec "Orders list"): text that
 * is an Iranian mobile number is an exact match on the purchaser or recipient phone; otherwise all-digit
 * text (any script) is an exact order number; otherwise a normalized contains-match on the names.
 */
export function classifyOrderSearch(q: string | undefined): Pick<repository.OrderFilter, "phoneE164" | "orderNumber" | "namePattern"> {
  if (!q) return {};
  const phoneE164 = normalizeIranianMobile(q);
  if (phoneE164) return { phoneE164 };
  if (/^\d+$/.test(normalizeDigits(q.trim()))) return { orderNumber: parseOrderNumberQuery(q) ?? -1 };
  const normalized = normalizeSearchText(q);
  return normalized ? { namePattern: containsPattern(normalized) } : {};
}

/** A Gregorian `YYYY-MM-DD` day's start in Asia/Tehran, as an instant. */
const dayStart = (day: string) => new Date(joinInstant(day, "00:00")!);
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function toItem(row: repository.AdminOrderRecord): AdminOrderListItem {
  const paymentSources: OrderPaymentSource[] = [...(row.paidByWallet ? (["wallet"] as const) : []), ...(row.paidAtBank ? (["bank"] as const) : [])];
  const flags: OrderRowFlag[] = [];
  if (row.cancellationRequested) flags.push("cancellation-requested");
  if (row.paymentUnderReview) flags.push("payment-under-review");
  if (row.refundPending) flags.push("refund-pending");
  if (row.refundPending && row.refundDetailsNeeded) flags.push("refund-details-needed");
  if (row.deliveryCorrected) flags.push("delivery-corrected");
  if (row.giftWrap) flags.push("gift-wrap");
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    createdAt: row.createdAt.toISOString(),
    purchaserName: `${row.purchaserGivenName} ${row.purchaserFamilyName}`.trim(),
    purchaserPhone: row.purchaserPhone,
    purchaserDisabled: row.purchaserDisabled,
    itemCount: row.itemCount,
    payableTotalToman: row.payableTotalToman,
    paymentSources,
    state: row.state,
    flags,
  };
}

/**
 * One page of the Orders list, 20 per page, with the real Needs action count. Read-only: it writes nothing,
 * is not audited and runs no lazy expiry, so an overdue pending order stays pending until the tick or a
 * shopper read expires it.
 */
export async function listAdminOrders({ db }: AdminOrdersDeps, query: AdminOrderListQuery): Promise<AdminOrderList> {
  const filter: repository.OrderFilter = {
    tab: query.tab,
    ...(query.state ? { state: query.state } : {}),
    ...classifyOrderSearch(query.q),
    ...(query.from ? { from: dayStart(query.from) } : {}),
    ...(query.to ? { toExclusive: dayStart(nextDay(query.to)) } : {}),
    ...(query.flag ? { flag: query.flag } : {}),
    ...(query.tab === "all" && query.sort === "oldest" ? { oldestFirst: true } : {}),
  };
  const [{ rows, total }, needsActionCount] = await Promise.all([repository.listOrders(db, filter, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE }), repository.countNeedsAction(db)]);
  return { items: rows.map(toItem), total, page: query.page, pageSize: ADMIN_PAGE_SIZE, needsActionCount };
}
