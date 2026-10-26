import { z } from "zod";
import type { AuditFacts, AuditTarget } from "../utils/audit-sentence";

/** The feed shows 20 events per page, newest first, paged with an opaque keyset cursor (no totals, no page numbers). */
export const AUDIT_PAGE_SIZE = 20;
export const adminAuditListQuerySchema = z.object({
  cursor: z
    .string()
    .max(1024)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
});
export type AdminAuditListQuery = z.output<typeof adminAuditListQuerySchema>;

export interface AdminAuditActor {
  id: string;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string;
}

/** One row of the feed: a bounded projection, never the raw change summary. */
export interface AdminAuditListItem {
  id: string;
  createdAt: string;
  action: string;
  outcome: "success" | "denied" | "failed";
  reason: string | null;
  actor: AdminAuditActor | null;
  entityType: string;
  entityId: string | null;
  changeCount: number;
  /** The allow-listed summary fields of an action with a sentence (never free text); null for any other action. */
  facts: AuditFacts | null;
  /** The record the sentence names, resolved through `targets`. */
  target: AuditTarget | null;
}

/** Names for the targets of the rows on this page: one batched lookup per entity type, only ids found. */
export interface AdminAuditTargets {
  user: Record<string, string>;
  role: Record<string, string>;
  order: Record<string, number>;
}

/** Each cursor is null when nothing lies further in that direction (Previous disabled on the newest page, Next on the last). */
export interface AdminAuditList {
  items: AdminAuditListItem[];
  targets: AdminAuditTargets;
  nextCursor: string | null;
  previousCursor: string | null;
}

/** One event in full, fetched when its card opens: the stored (already redacted) summary, never more. */
export interface AdminAuditEvent {
  id: string;
  createdAt: string;
  action: string;
  outcome: "success" | "denied" | "failed";
  reason: string | null;
  actor: AdminAuditActor | null;
  entityType: string;
  entityId: string | null;
  correlationId: string | null;
  summary: unknown;
}
