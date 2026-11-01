import {
  cancellationsReportSchema,
  customersReportSchema,
  discountsReportSchema,
  ordersReportSchema,
  paymentsReportSchema,
  productsReportSchema,
  walletReportSchema,
  type CancellationsReport,
  type CustomersReport,
  type DiscountsReport,
  type OrdersReport,
  type PaymentsReport,
  type ProductsReport,
  type WalletReport,
} from "../../shared/schemas/admin-analytics";
import { ORDER_STATES } from "../../shared/constants/database-enums";
import { accountsCreatedByDay, accountTotals, countAccountsCreated, customerFigures, newCustomersByDay } from "../repositories/admin-customer-analytics.repository";
import { bottlesByDay, bottleTotals, mostFavorited, perfumeCounts, perfumesWithNoSales } from "../repositories/admin-products-report.repository";
import { countOrdersByState, paymentCompletionByDay, shipHoursQuantiles } from "../repositories/admin-fulfilment.repository";
import { countRefundsAwaitingBankDetails, oldestPaidAwaitingSince } from "../repositories/admin-orders.repository";
import { paymentCompletion } from "../repositories/admin-payment-health.repository";
import { failureCodes, gatewayAttemptsByDay, manualReturns, type GatewayDay } from "../repositories/admin-payments-report.repository";
import { refundsCompleted, refundsPending, requestsByDay, requestsByReason } from "../repositories/admin-cancellations-report.repository";
import { countNeedsReview, oldestNeedsReviewSince } from "../repositories/reconciliation-cases.repository";
import { walletFlowsByDay, walletFlowTotals } from "../repositories/admin-wallet-report.repository";
import { discountByDay, discountPeriod, perCode, perPromotion } from "../repositories/admin-discounts-report.repository";
import { countCancellationRequests, walletOwed } from "../repositories/admin-shop-analytics.repository";
import { salesByDay } from "../repositories/admin-sales-trend.repository";
import { salesTotals } from "../repositories/admin-sales.repository";
import { topPerfumes } from "../repositories/admin-top-perfumes.repository";
import type { AdminActor } from "./authorization";
import { chartOf, oneDecimal, ratio, runReport, totalOf, type DayRow, type ReportDeps } from "./admin-report-support";

// The seven reports besides Sales (`.specs/admin-analytics/spec.md` "Report contents"). Each reuses the metric queries the
// Dashboard modules use where there is one; the per-day rows below feed the main chart.

type Query = Record<string, unknown>;
const compared = <T>(current: T, previous: T) => ({ current, previous });
const iso = (date: Date | null) => (date ? date.toISOString() : null);
const dayRows = <T extends { day: string }>(rows: T[], pick: (row: T) => number[]): DayRow[] => rows.map((row) => ({ day: row.day, v: pick(row) }));
const count = (v: number[]) => v[0] ?? 0;
const rate = (v: number[]) => ratio(v[0] ?? 0, v[1] ?? 0);

export const getProductsReport = (deps: ReportDeps, actor: AdminActor, query: Query): Promise<ProductsReport> =>
  runReport(deps, actor, "products", query, productsReportSchema, {
    period: async (ctx) => {
      const { tx, resolved } = ctx;
      const [current, previous, days, previousDays, top, favorites] = await Promise.all([
        bottleTotals(tx, resolved.window),
        bottleTotals(tx, resolved.previous),
        bottlesByDay(tx, resolved.window),
        bottlesByDay(tx, resolved.previous),
        topPerfumes(tx, resolved.window, 10),
        mostFavorited(tx, 10),
      ]);
      return {
        figures: { bottlesSold: compared(current.bottles, previous.bottles), perfumesSold: compared(current.perfumes, previous.perfumes) },
        chart: chartOf(ctx, dayRows(days, (row) => [row.bottles]), dayRows(previousDays, (row) => [row.bottles]), 1, [{ key: "bottles", kind: "bar", format: "count", value: count }]),
        topPerfumes: top.map((row) => ({ perfumeId: row.perfumeId, nameFa: row.nameFa, nameEn: row.nameEn, archived: row.archived, bottles: row.bottles, netSalesToman: row.netSalesToman })),
        mostFavorited: favorites,
      };
    },
    now: async ({ tx, clock }) => {
      const [counts, noSales] = await Promise.all([perfumeCounts(tx), perfumesWithNoSales(tx, clock, 25)]);
      return { now: { counts, noSales } };
    },
  });

export const getCustomersReport = (deps: ReportDeps, actor: AdminActor, query: Query): Promise<CustomersReport> =>
  runReport(deps, actor, "customers", query, customersReportSchema, {
    period: async (ctx) => {
      const { tx, resolved } = ctx;
      const [accounts, previousAccounts, figures, previousFigures, created, previousCreated, buyers, previousBuyers] = await Promise.all([
        countAccountsCreated(tx, resolved.window),
        countAccountsCreated(tx, resolved.previous),
        customerFigures(tx, resolved.window),
        customerFigures(tx, resolved.previous),
        accountsCreatedByDay(tx, resolved.window),
        accountsCreatedByDay(tx, resolved.previous),
        newCustomersByDay(tx, resolved.window),
        newCustomersByDay(tx, resolved.previous),
      ]);
      const series = (key: string) => [{ key, kind: "bar" as const, format: "count" as const, value: count }];
      const rows = (list: { day: string; count: number }[]) => dayRows(list, (row) => [row.count]);
      return {
        figures: {
          newAccounts: compared(accounts, previousAccounts),
          newCustomers: compared(figures.newCustomers, previousFigures.newCustomers),
          returningRate: compared(ratio(figures.returningBuyers, figures.buyers), ratio(previousFigures.returningBuyers, previousFigures.buyers)),
        },
        chart: chartOf(ctx, rows(created), rows(previousCreated), 1, series("newAccounts")),
        newCustomersChart: chartOf(ctx, rows(buyers), rows(previousBuyers), 1, series("newCustomers")),
      };
    },
    now: async ({ tx }) => ({ now: { accounts: await accountTotals(tx) } }),
  });

export const getOrdersReport = (deps: ReportDeps, actor: AdminActor, query: Query): Promise<OrdersReport> =>
  runReport(deps, actor, "orders", query, ordersReportSchema, {
    period: async (ctx) => {
      const { tx, resolved } = ctx;
      const [completion, previousCompletion, ship, previousShip, sales, previousSales, completionDays, previousCompletionDays] = await Promise.all([
        paymentCompletion(tx, resolved.window),
        paymentCompletion(tx, resolved.previous),
        shipHoursQuantiles(tx, resolved.window),
        shipHoursQuantiles(tx, resolved.previous),
        salesByDay(tx, resolved.window),
        salesByDay(tx, resolved.previous),
        paymentCompletionByDay(tx, resolved.window),
        paymentCompletionByDay(tx, resolved.previous),
      ]);
      const hours = (value: number | null) => (value === null ? null : oneDecimal(value));
      const paidRows = (list: typeof sales) => dayRows(list, (row) => [row.paidOrders]);
      const completionRows = (list: typeof completionDays) => dayRows(list, (row) => [row.completed, row.decided]);
      return {
        figures: {
          completionRate: compared(ratio(completion.numerator, completion.denominator), ratio(previousCompletion.numerator, previousCompletion.denominator)),
          medianHoursToShip: compared(hours(ship.median), hours(previousShip.median)),
          p90HoursToShip: compared(hours(ship.p90), hours(previousShip.p90)),
        },
        chart: chartOf(ctx, paidRows(sales), paidRows(previousSales), 1, [{ key: "paidOrders", kind: "bar", format: "count", value: count }]),
        completionChart: chartOf(ctx, completionRows(completionDays), completionRows(previousCompletionDays), 2, [{ key: "completionRate", kind: "line", format: "percent", value: rate }]),
      };
    },
    now: async ({ tx }) => {
      const [counts, oldest] = await Promise.all([countOrdersByState(tx), oldestPaidAwaitingSince(tx)]);
      return { now: { statuses: ORDER_STATES.map((state) => ({ state, count: counts[state] })), oldestPaidAt: iso(oldest) } };
    },
  });

/** Per day: orders succeeded, orders finished, top-ups succeeded, top-ups finished. */
const gatewayRows = (list: GatewayDay[]): DayRow[] => {
  const byDay = new Map<string, number[]>();
  for (const row of list) {
    const v = byDay.get(row.day) ?? [0, 0, 0, 0];
    const offset = row.kind === "order" ? 0 : 2;
    v[offset] = (v[offset] ?? 0) + row.succeeded;
    v[offset + 1] = (v[offset + 1] ?? 0) + row.finished;
    byDay.set(row.day, v);
  }
  return [...byDay].map(([day, v]) => ({ day, v }));
};

export const getPaymentsReport = (deps: ReportDeps, actor: AdminActor, query: Query): Promise<PaymentsReport> =>
  runReport(deps, actor, "payments", query, paymentsReportSchema, {
    period: async (ctx) => {
      const { tx, resolved } = ctx;
      const [days, previousDays, codes, returns, previousReturns] = await Promise.all([
        gatewayAttemptsByDay(tx, resolved.window),
        gatewayAttemptsByDay(tx, resolved.previous),
        failureCodes(tx, resolved.window),
        manualReturns(tx, resolved.window),
        manualReturns(tx, resolved.previous),
      ]);
      const current = totalOf(gatewayRows(days), 4);
      const previous = totalOf(gatewayRows(previousDays), 4);
      return {
        figures: {
          gatewayOrders: compared(ratio(current[0]!, current[1]!), ratio(previous[0]!, previous[1]!)),
          gatewayTopups: compared(ratio(current[2]!, current[3]!), ratio(previous[2]!, previous[3]!)),
          manualReturns: { count: compared(returns.count, previousReturns.count), toman: compared(returns.toman, previousReturns.toman) },
        },
        chart: chartOf(ctx, gatewayRows(days), gatewayRows(previousDays), 4, [{ key: "gatewaySuccess", kind: "line", format: "percent", value: (v) => ratio((v[0] ?? 0) + (v[2] ?? 0), (v[1] ?? 0) + (v[3] ?? 0)) }]),
        split: { orders: { succeeded: current[0]!, finished: current[1]! }, topups: { succeeded: current[2]!, finished: current[3]! } },
        failureCodes: codes,
      };
    },
    now: async ({ tx }) => {
      const [needsReview, oldest] = await Promise.all([countNeedsReview(tx), oldestNeedsReviewSince(tx)]);
      return { now: { needsReview: { count: needsReview, oldestAt: iso(oldest) } } };
    },
  });

export const getCancellationsReport = (deps: ReportDeps, actor: AdminActor, query: Query): Promise<CancellationsReport> =>
  runReport(deps, actor, "cancellations", query, cancellationsReportSchema, {
    period: async (ctx) => {
      const { tx, resolved } = ctx;
      const [requests, previousRequests, sales, previousSales, completed, previousCompleted, days, previousDays, reasons] = await Promise.all([
        countCancellationRequests(tx, resolved.window),
        countCancellationRequests(tx, resolved.previous),
        salesTotals(tx, resolved.window),
        salesTotals(tx, resolved.previous),
        refundsCompleted(tx, resolved.window),
        refundsCompleted(tx, resolved.previous),
        requestsByDay(tx, resolved.window),
        requestsByDay(tx, resolved.previous),
        requestsByReason(tx, resolved.window),
      ]);
      const sum = (list: typeof completed, field: "count" | "toman") => list.reduce((total, row) => total + row[field], 0);
      const rows = (list: typeof days) => dayRows(list, (row) => [row.count]);
      return {
        figures: {
          requests: compared(requests, previousRequests),
          cancelledAfterPaymentRate: compared(ratio(sales.reversedOrders, sales.paidOrders), ratio(previousSales.reversedOrders, previousSales.paidOrders)),
          refundsCompleted: { count: compared(sum(completed, "count"), sum(previousCompleted, "count")), toman: compared(sum(completed, "toman"), sum(previousCompleted, "toman")) },
        },
        chart: chartOf(ctx, rows(days), rows(previousDays), 1, [{ key: "requests", kind: "bar", format: "count", value: count }]),
        byReason: reasons,
        completedByMethod: completed,
      };
    },
    now: async ({ tx }) => {
      const [pending, waiting] = await Promise.all([refundsPending(tx), countRefundsAwaitingBankDetails(tx)]);
      return { now: { refundsPending: { count: pending.count, toman: pending.toman, waitingForBankDetails: waiting } } };
    },
  });

export const getWalletReport = (deps: ReportDeps, actor: AdminActor, query: Query): Promise<WalletReport> =>
  runReport(deps, actor, "wallet", query, walletReportSchema, {
    period: async (ctx) => {
      const { tx, resolved } = ctx;
      const [flows, previousFlows, days, previousDays] = await Promise.all([
        walletFlowTotals(tx, resolved.window),
        walletFlowTotals(tx, resolved.previous),
        walletFlowsByDay(tx, resolved.window),
        walletFlowsByDay(tx, resolved.previous),
      ]);
      const rows = (list: typeof days) => dayRows(list, (row) => [row.topUpsToman, row.spentToman]);
      return {
        figures: { topUps: compared(flows.topUpsToman, previousFlows.topUpsToman), spent: compared(flows.spentToman, previousFlows.spentToman) },
        chart: chartOf(ctx, rows(days), rows(previousDays), 2, [
          { key: "topUps", kind: "bar", format: "money", value: (v) => v[0] ?? 0, compare: false },
          { key: "spent", kind: "bar", format: "money", value: (v) => v[1] ?? 0, compare: false },
        ]),
        flows: {
          topUps: compared(flows.topUpsToman, previousFlows.topUpsToman),
          spent: compared(flows.spentToman, previousFlows.spentToman),
          refundsToWallet: compared(flows.refundsToman, previousFlows.refundsToman),
          adminCredits: compared(flows.adminCreditsToman, previousFlows.adminCreditsToman),
          adminDebits: compared(flows.adminDebitsToman, previousFlows.adminDebitsToman),
        },
      };
    },
    now: async ({ tx }) => {
      const owed = await walletOwed(tx);
      return { now: { owedToman: owed.owedToman, heldToman: owed.heldToman } };
    },
  });

export const getDiscountsReport = (deps: ReportDeps, actor: AdminActor, query: Query): Promise<DiscountsReport> =>
  runReport(deps, actor, "discounts", query, discountsReportSchema, {
    period: async (ctx) => {
      const { tx, resolved } = ctx;
      const [current, previous, days, previousDays, codes, promotions] = await Promise.all([
        discountPeriod(tx, resolved.window),
        discountPeriod(tx, resolved.previous),
        discountByDay(tx, resolved.window),
        discountByDay(tx, resolved.previous),
        perCode(tx, resolved.window),
        perPromotion(tx, resolved.window),
      ]);
      const rows = (list: typeof days) => dayRows(list, (row) => [row.discountToman]);
      return {
        figures: {
          discountGiven: compared(current.discountGivenToman, previous.discountGivenToman),
          costShare: compared(ratio(current.discountGivenToman, current.merchandiseToman), ratio(previous.discountGivenToman, previous.merchandiseToman)),
          ordersWithCode: compared(ratio(current.ordersWithCode, current.paidOrders), ratio(previous.ordersWithCode, previous.paidOrders)),
          promotionSavings: compared(current.promotionSavingsToman, previous.promotionSavingsToman),
        },
        chart: chartOf(ctx, rows(days), rows(previousDays), 1, [{ key: "discountGiven", kind: "bar", format: "money", value: count }]),
        codes,
        promotions,
      };
    },
  });
