import { z } from "zod";

/** The list shows the newest 20 events; filters, cursor and the Details panel come with later slices. */
export const AUDIT_PAGE_SIZE = 20;
export const adminAuditListQuerySchema = z.object({});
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
}

export interface AdminAuditList {
  items: AdminAuditListItem[];
}
