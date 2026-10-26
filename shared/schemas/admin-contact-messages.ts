import { z } from "zod";
import { CONTACT_MESSAGE_STATUSES, type ContactMessageStatus } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";

// Shared by the admin Messages API (Zod at the boundary) and the Messages tab (admin-shop-content spec "Messages tab").

/** The characters of a message the list shows: the row clamps it to two lines, the open message comes later. */
export const CONTACT_MESSAGE_EXCERPT_MAX = 200;

/** `GET /api/v1/admin/shop-content/messages`: the inner tab (`status`, default `new`), the one search box `q` and the page. */
export const adminContactMessageListQuerySchema = adminListQuerySchema.extend({
  status: z.enum(CONTACT_MESSAGE_STATUSES).default("new"),
});
export type AdminContactMessageListQuery = z.output<typeof adminContactMessageListQuerySchema>;

/** One message as the list shows it. The personal fields are null once the retention purge has run (`personalPurgedAt` is set). */
export interface AdminContactMessageItem {
  id: string;
  status: ContactMessageStatus;
  givenName: string | null;
  familyName: string | null;
  /** The canonical `+98` form; the client formats it. */
  phoneE164: string | null;
  /** True when the sender was signed in; never exposes the account itself. */
  signedIn: boolean;
  /** The first characters of the text, line breaks kept. */
  excerpt: string | null;
  locale: "fa" | "en";
  createdAt: string;
  handledAt: string | null;
  /** The admin who handled it; their name is null when their profile has none. */
  handler: { id: string; name: string | null } | null;
  personalPurgedAt: string | null;
}

export interface AdminContactMessageList {
  items: AdminContactMessageItem[];
  /** The page returned: a page past the end answers with the last page, so the client can correct its address. */
  page: number;
  pageSize: number;
  hasNext: boolean;
  /** Every message in each status, whatever the search: the inner tab shows the New count. */
  counts: { new: number; handled: number };
}

/** One message in full, for the Sheet: the list item plus the whole text and the sender's account (for the user link). */
export interface AdminContactMessageDetail extends Omit<AdminContactMessageItem, "excerpt"> {
  /** The whole text, line breaks kept; shown as text, never HTML. Null once the personal details are purged. */
  body: string | null;
  /** The sender's account when they were signed in; the client links to it only when the viewer may open it. */
  userId: string | null;
}
