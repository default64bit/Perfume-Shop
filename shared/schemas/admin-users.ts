import { z } from "zod";
import { USER_STATUSES } from "../constants/database-enums";
import { normalizeIranianMobile } from "../utils/phone";
import { accountUpdateSchema, personNameSchema } from "./account";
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

/** `GET .../{id}`: the detail plus whether the viewing admin holds `super`, so the page hides the actions the rules refuse them. */
export interface AdminUserPage extends AdminUserDetail {
  viewerIsSuper: boolean;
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

const roleIds = z
  .array(z.string({ required_error: "required", invalid_type_error: "invalid" }).uuid("invalid"), { required_error: "required", invalid_type_error: "invalid" })
  .max(50, "too_many")
  .transform((ids) => [...new Set(ids)]);

/**
 * `POST` create: the phone (any Iranian mobile form, stored as `+989XXXXXXXXX`), both names or neither,
 * and the roles for a new admin. No code or SMS is sent.
 */
export const userCreateSchema = z
  .object({
    phone: z
      .string({ required_error: "required", invalid_type_error: "invalid" })
      .transform((value, ctx) => {
        const normalized = normalizeIranianMobile(value);
        if (!normalized) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
        return normalized ?? z.NEVER;
      }),
    givenName: personNameSchema.optional(),
    familyName: personNameSchema.optional(),
    roleIds: roleIds.optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    // Both names or neither: the missing one is the one the form must fill.
    if (body.givenName !== undefined && body.familyName === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["familyName"], message: "required" });
    if (body.familyName !== undefined && body.givenName === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["givenName"], message: "required" });
  });
export type UserCreateBody = z.output<typeof userCreateSchema>;

/** `PUT .../roles`: the whole set of roles the account should hold; an empty set is refused by the service (`last_role`, or a required role when promoting). */
export const userRolesSchema = z.object({ roleIds }).strict();
export type UserRolesBody = z.output<typeof userRolesSchema>;
