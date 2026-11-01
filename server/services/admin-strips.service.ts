import { STRIP_PERMISSIONS, isStripKey } from "../../shared/constants/analytics";
import { stripSchema, type Strip, type StripFigure } from "../../shared/schemas/admin-analytics";
import { dayIso, dayNumber, resolveRange, startOfDay, tehranDay } from "../../shared/utils/business-calendar";
import { accountsCreatedByDay, accountTotals, countAccountsCreated } from "../repositories/admin-customer-analytics.repository";
import { countOrdersByState, medianHoursToShip } from "../repositories/admin-fulfilment.repository";
import { salesTotals } from "../repositories/admin-sales.repository";
import { analyticsCache, analyticsTtl } from "../utils/analytics-cache";
import { DomainError } from "../utils/domain-errors";
import { withAnalyticsTimeout } from "./admin-dashboard.service";
import { oneDecimal, type ReportDeps } from "./admin-report-support";
import type { AdminActor } from "./authorization";

// Analytics strips on admin pages (`.specs/admin-analytics/spec.md` "Analytics strips on admin pages"). A strip needs only its page's
// permission, never `view-analytics`; a figure that draws on other data would also need that data's key and is left out without it
// (the two strips so far have none). Permission is checked before the cache is read. Figures dated "now" are read live on every
// request and never cached; the rest are cached like any period figure and share one entry between admins.

const RANGE_SEPARATOR = "|";

/** Orders: today's Net sales and Paid orders against yesterday at the same time, the Paid orders waiting now, and the median hours paid → shipped over 30 days. */
async function ordersStrip({ db, cache, now }: Required<ReportDeps>): Promise<StripFigure[]> {
  const clock = now();
  const today = tehranDay(clock);
  const start = startOfDay(today);
  // Yesterday's window ends as far into its day as today's has gone, so the two compare like for like.
  const yesterdayStart = startOfDay(today - 1);
  const yesterday = { from: yesterdayStart, to: new Date(Math.min(start.getTime(), yesterdayStart.getTime() + (clock.getTime() - start.getTime()))) };
  const thirty = resolveRange("last-30-days", clock);
  const key = ["strip-orders", dayIso(today), thirty.window.from.toISOString()].join(RANGE_SEPARATOR);
  const period = await cache.remember(key, analyticsTtl(true), () =>
    withAnalyticsTimeout(db, async (tx) => {
      const [current, previous, median, previousMedian] = await Promise.all([
        salesTotals(tx, { from: start, to: clock }),
        salesTotals(tx, yesterday),
        medianHoursToShip(tx, thirty.window),
        medianHoursToShip(tx, thirty.previous),
      ]);
      return {
        netSales: { current: current.paidAmountToman - current.reversalsToman, previous: previous.paidAmountToman - previous.reversalsToman },
        paidOrders: { current: current.paidOrders, previous: previous.paidOrders },
        median: { current: median === null ? null : oneDecimal(median), previous: previousMedian === null ? null : oneDecimal(previousMedian) },
      };
    }),
  );
  const counts = await withAnalyticsTimeout(db, (tx) => countOrdersByState(tx));
  return [
    { key: "netSales", kind: "money", window: "today", value: period.netSales.current, previous: period.netSales.previous },
    { key: "paidOrders", kind: "count", window: "today", value: period.paidOrders.current, previous: period.paidOrders.previous },
    { key: "awaitingProcessing", kind: "count", window: "now", value: counts.paid, previous: null },
    { key: "medianHoursToShip", kind: "hours", window: "last-30-days", value: period.median.current, previous: period.median.previous },
  ];
}

/** Users: accounts created in the last 30 days (with a daily sparkline and the change from the 30 days before), then every account, the disabled ones and the admins now. */
async function usersStrip({ db, cache, now }: Required<ReportDeps>): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const key = ["strip-users", dayIso(tehranDay(clock)), thirty.window.from.toISOString()].join(RANGE_SEPARATOR);
  const [period, totals] = await Promise.all([
    cache.remember(key, analyticsTtl(true), () =>
      withAnalyticsTimeout(db, async (tx) => {
        const [current, previous, byDay] = await Promise.all([countAccountsCreated(tx, thirty.window), countAccountsCreated(tx, thirty.previous), accountsCreatedByDay(tx, thirty.window)]);
        const counts = new Map(byDay.map((entry) => [entry.day, entry.count]));
        const first = dayNumber(thirty.firstDay);
        const sparkline = Array.from({ length: dayNumber(thirty.lastDay) - first + 1 }, (_, i) => counts.get(dayIso(first + i)) ?? 0);
        return { current, previous, sparkline };
      }),
    ),
    withAnalyticsTimeout(db, (tx) => accountTotals(tx)),
  ]);
  return [
    { key: "newAccounts", kind: "count", window: "last-30-days", value: period.current, previous: period.previous, sparkline: period.sparkline },
    { key: "totalAccounts", kind: "count", window: "now", value: totals.all, previous: null },
    { key: "disabledAccounts", kind: "count", window: "now", value: totals.disabled, previous: null },
    { key: "admins", kind: "count", window: "now", value: totals.admins, previous: null },
  ];
}

/**
 * One page strip. `404 not_found` for an unknown key, `403` without the page's permission (checked before the cache),
 * `503 analytics_timeout` when a query runs over 5 s.
 */
export async function getStrip({ db, cache = analyticsCache, now = () => new Date() }: ReportDeps, actor: AdminActor, stripKey: unknown): Promise<Strip> {
  if (!isStripKey(stripKey)) throw new DomainError(404, "Not Found", "not_found");
  if (!actor.has(STRIP_PERMISSIONS[stripKey])) throw new DomainError(403, "Forbidden", "forbidden");
  const deps = { db, cache, now };
  const figures = stripKey === "orders" ? await ordersStrip(deps) : await usersStrip(deps);
  return stripSchema.parse({ strip: stripKey, figures });
}
