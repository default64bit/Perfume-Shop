import { ADMIN_BLOG_STATUS_FILTERS, type AdminBlogStatusFilter } from "../schemas/admin-blog";

export const ADMIN_BLOG_TABS = ["articles", "categories"] as const;
export type AdminBlogTab = (typeof ADMIN_BLOG_TABS)[number];

export interface AdminBlogArticlesUrlState {
  q?: string;
  category?: string;
  status: AdminBlogStatusFilter;
  page: number;
}

export interface AdminBlogCategoriesUrlState {
  q?: string;
  page: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

const parsePage = (value: unknown): number => {
  const n = Number(first(value));
  return Number.isInteger(n) && n >= 1 ? n : 1;
};

export function parseAdminBlogTab(query: Record<string, unknown>): AdminBlogTab {
  const tab = first(query.tab);
  return ADMIN_BLOG_TABS.find((candidate) => candidate === tab) ?? "articles";
}

export function parseAdminBlogArticlesUrl(query: Record<string, unknown>): AdminBlogArticlesUrlState {
  const q = first(query.q)?.trim();
  const category = first(query.category)?.trim();
  const rawStatus = first(query.status);
  const status = ADMIN_BLOG_STATUS_FILTERS.find((candidate) => candidate === rawStatus) ?? "all";
  const state: AdminBlogArticlesUrlState = { status, page: parsePage(query.page) };
  if (q) state.q = q;
  if (category && UUID.test(category)) state.category = category;
  return state;
}

export function buildAdminBlogArticlesUrlQuery(state: AdminBlogArticlesUrlState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.q) query.q = state.q;
  if (state.category) query.category = state.category;
  if (state.status !== "all") query.status = state.status;
  if (state.page > 1) query.page = String(state.page);
  return query;
}

export function parseAdminBlogCategoriesUrl(query: Record<string, unknown>): AdminBlogCategoriesUrlState {
  const q = first(query.q)?.trim();
  const state: AdminBlogCategoriesUrlState = { page: parsePage(query.page) };
  if (q) state.q = q;
  return state;
}

export function buildAdminBlogCategoriesUrlQuery(state: AdminBlogCategoriesUrlState): Record<string, string> {
  const query: Record<string, string> = { tab: "categories" };
  if (state.q) query.q = state.q;
  if (state.page > 1) query.page = String(state.page);
  return query;
}
