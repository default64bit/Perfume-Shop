import { AUDIT_GROUPS, type AuditGroup } from "../constants/audit-actions";

/** The Audit log page's URL state (admin-audit-log spec "Filters" and "Cursor paging"). */
export interface AuditListState {
  /** An exact entity id or request id. */
  q?: string;
  group?: AuditGroup;
  /** A user id or `system`. */
  actor?: string;
  /** Gregorian `YYYY-MM-DD` days in Asia/Tehran. */
  from?: string;
  to?: string;
  /** The entity chip: both together restrict the feed to one entity. */
  entityType?: string;
  entityId?: string;
  cursor?: string;
}

/** The query keys this state owns; any other key in the URL is left alone. */
export const AUDIT_URL_KEYS = ["q", "group", "actor", "from", "to", "entityType", "entityId", "cursor"] as const;

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

const realDay = (value: string | undefined): string | undefined => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the URL query; an invalid value (unknown group, an actor that is neither a uuid nor `system`, a malformed day) is dropped. */
export function parseAuditListUrl(query: Record<string, unknown>): AuditListState {
  const state: AuditListState = {};
  const q = first(query.q)?.trim();
  if (q) state.q = q.slice(0, 100);
  const group = AUDIT_GROUPS.find((candidate) => candidate === first(query.group));
  if (group) state.group = group;
  const actor = first(query.actor);
  if (actor && (actor === "system" || UUID.test(actor))) state.actor = actor;
  const from = realDay(first(query.from));
  const to = realDay(first(query.to));
  if (from) state.from = from;
  if (to) state.to = to;
  // Either half alone is ignored; an entityType is 1-64 of a-z, 0-9, _, - and an entityId at most 128 characters.
  const entityType = first(query.entityType);
  const entityId = first(query.entityId)?.trim();
  if (entityType && /^[a-z0-9_-]{1,64}$/.test(entityType) && entityId && entityId.length <= 128) {
    state.entityType = entityType;
    state.entityId = entityId;
  }
  const cursor = first(query.cursor);
  if (cursor && cursor.length <= 1024 && /^[A-Za-z0-9_-]+$/.test(cursor)) state.cursor = cursor;
  return state;
}

/** The URL query for a state: only what is set. */
export function buildAuditListUrlQuery(state: AuditListState): Record<string, string> {
  const query: Record<string, string> = {};
  for (const key of AUDIT_URL_KEYS) if (state[key]) query[key] = state[key] as string;
  return query;
}

/** Whether any search, filter or the entity chip is active (the cursor is not one). */
export const hasAuditFilters = (state: AuditListState): boolean => Boolean(state.q || state.group || state.actor || state.from || state.to || state.entityId);
