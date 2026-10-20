import { PERFUME_AVAILABILITIES, PERFUME_GENDERS, PERFUME_STATUSES, PERFUME_TEMPERATURES } from "../constants/database-enums";

/** The Products list's URL state (`q`, the five filters, `page`): what the page reads and writes in the query string. */
export interface ProductListState {
  q?: string;
  status?: (typeof PERFUME_STATUSES)[number];
  availability?: (typeof PERFUME_AVAILABILITIES)[number];
  /** A brand id, or `none` for perfumes without a brand. */
  brand?: string;
  gender?: (typeof PERFUME_GENDERS)[number];
  temperature?: (typeof PERFUME_TEMPERATURES)[number];
  page: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};
const oneOf = <T extends string>(values: readonly T[], value: string | undefined): T | undefined => values.find((candidate) => candidate === value);

/** Reads the URL query; an unknown or invalid value is dropped (the client never sends it to the API). */
export function parseProductListUrl(query: Record<string, unknown>): ProductListState {
  const q = first(query.q)?.trim();
  const brand = first(query.brand);
  const page = Number(first(query.page));
  const state: ProductListState = { page: Number.isInteger(page) && page >= 1 ? page : 1 };
  if (q) state.q = q;
  const status = oneOf(PERFUME_STATUSES, first(query.status));
  if (status) state.status = status;
  const availability = oneOf(PERFUME_AVAILABILITIES, first(query.availability));
  if (availability) state.availability = availability;
  if (brand === "none" || (brand && UUID.test(brand))) state.brand = brand;
  const gender = oneOf(PERFUME_GENDERS, first(query.gender));
  if (gender) state.gender = gender;
  const temperature = oneOf(PERFUME_TEMPERATURES, first(query.temperature));
  if (temperature) state.temperature = temperature;
  return state;
}

/** The URL query for a state: only what differs from the defaults (no filters, page 1). */
export function buildProductListUrlQuery(state: ProductListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.q) query.q = state.q;
  for (const key of ["status", "availability", "brand", "gender", "temperature"] as const) {
    const value = state[key];
    if (value) query[key] = value;
  }
  if (state.page > 1) query.page = String(state.page);
  return query;
}
