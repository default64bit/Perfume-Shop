import { z } from "zod";
import { USER_STATUSES } from "../constants/database-enums";
import { accountUpdateSchema } from "./account";
import { adminListQuerySchema } from "./admin-list";

// Shared by the users API (Zod at the boundary) and the Users pages (admin-users spec).

export const USER_TYPES = ["shopper", "admin"] as const;
export type UserType = (typeof USER_TYPES)[number];

/** `GET` list: the shared `q` and `page`, plus the type, status and role filters (a role implies admins). */
export const userListQuerySchema = adminListQuerySchema.extend({
  type: z.enum(USER_TYPES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  role: z.string().uuid("invalid").optional(),
});
export type UserListQuery = z.output<typeof userListQuerySchema>;

export interface AdminUserRole {
  id: string;
  name: string;
  isSuper: boolean;
}

export interface AdminUserRow {
  id: string;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string;
  status: (typeof USER_STATUSES)[number];
  /** Holds at least one role. */
  isAdmin: boolean;
  isDefaultAdmin: boolean;
  /** The requesting admin's own account. */
  isSelf: boolean;
  /** Super first, then by name. */
  roles: AdminUserRole[];
  createdAt: string;
  /** The latest `last_seen_at` of any of the account's sessions; null if it never signed in. */
  lastActiveAt: string | null;
}

export interface AdminUserDetail extends AdminUserRow {
  /** Sessions that are not revoked and not expired. */
  activeSessionCount: number;
}

export interface AdminUserList {
  items: AdminUserRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** `PATCH .../{id}`: both names with the profile's rules (1 to 50 characters, trimmed); nothing else, so a stray `phone` is refused. */
export const userNamesSchema = accountUpdateSchema;
export type UserNamesBody = z.output<typeof userNamesSchema>;

export const USER_REASON_MIN = 3;
export const USER_REASON_MAX = 500;

/** Body of disable and enable: the admin's internal reason, trimmed plain text of 3 to 500 characters, never shown to the person. */
export const userReasonBodySchema = z.object({
  reason: z
    .string({ required_error: "required", invalid_type_error: "invalid" })
    .trim()
    .min(USER_REASON_MIN, "too_short")
    .max(USER_REASON_MAX, "too_long"),
});
export type UserReasonBody = z.output<typeof userReasonBodySchema>;
