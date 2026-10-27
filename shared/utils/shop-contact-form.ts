import {
  CONTACT_ADDRESS_MAX,
  CONTACT_EMAIL_MAX,
  CONTACT_HOURS_MAX,
  CONTACT_LINK_PLATFORM_MAX,
  CONTACT_LINK_URL_MAX,
  CONTACT_MAPS_URL_MAX,
  CONTACT_MESSAGING_LINKS_MAX,
  CONTACT_PHONE_MAX,
  CONTACT_PHONE_MIN,
  CONTACT_SOCIAL_LINKS_MAX,
  type AdminContact,
} from "../schemas/admin-shop-content";

// The Contact tab's form model (.specs/admin-shop-content/spec.md "Contact tab"): plain strings the inputs bind
// to, the signature that decides whether Save is enabled, and the mapping from a Zod or server error to the
// message the admin reads. The page validates with the same `contactSaveSchema` the API uses.

export type LinkGroupKey = "messagingLinks" | "socialLinks";

export const LINK_GROUPS: Record<LinkGroupKey, { max: number }> = {
  messagingLinks: { max: CONTACT_MESSAGING_LINKS_MAX },
  socialLinks: { max: CONTACT_SOCIAL_LINKS_MAX },
};

/** A link row as typed; `key` is a client-only identity so reordering keeps each row's focus and value. */
export interface LinkDraft {
  key: number;
  platform: string;
  url: string;
}

export interface ContactDetailsForm {
  email: string;
  phone: string;
  hoursFa: string;
  hoursEn: string;
  addressFa: string;
  addressEn: string;
  mapsUrl: string;
  messagingLinks: LinkDraft[];
  socialLinks: LinkDraft[];
}

let nextKey = 0;
export const emptyLink = (): LinkDraft => ({ key: ++nextKey, platform: "", url: "" });

export function formFromContact(contact: AdminContact): ContactDetailsForm {
  const rows = (links: AdminContact["messagingLinks"]) => links.map((row) => ({ key: ++nextKey, platform: row.platform, url: row.url }));
  return {
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    hoursFa: contact.hoursFa ?? "",
    hoursEn: contact.hoursEn ?? "",
    addressFa: contact.addressFa ?? "",
    addressEn: contact.addressEn ?? "",
    mapsUrl: contact.mapsUrl ?? "",
    messagingLinks: rows(contact.messagingLinks),
    socialLinks: rows(contact.socialLinks),
  };
}

/** The request body for `PUT contact` (before the shared schema trims it and turns blanks into null). */
export function bodyFromForm(form: ContactDetailsForm, expectedUpdatedAt: string) {
  const rows = (links: LinkDraft[]) => links.map(({ platform, url }) => ({ platform, url }));
  return { ...form, messagingLinks: rows(form.messagingLinks), socialLinks: rows(form.socialLinks), expectedUpdatedAt };
}

/** Equal while nothing the admin typed differs from what was loaded (the row keys do not count). */
export function formSignature(form: ContactDetailsForm): string {
  const rows = (links: LinkDraft[]) => links.map(({ platform, url }) => [platform, url]);
  return JSON.stringify({ ...form, messagingLinks: rows(form.messagingLinks), socialLinks: rows(form.socialLinks) });
}

export type ErrorKind = "email" | "phone" | "url" | "text";
export interface FieldRule {
  kind: ErrorKind;
  max?: number;
  min?: number;
}

const RULES: Record<string, FieldRule> = {
  email: { kind: "email", max: CONTACT_EMAIL_MAX },
  phone: { kind: "phone", max: CONTACT_PHONE_MAX, min: CONTACT_PHONE_MIN },
  hoursFa: { kind: "text", max: CONTACT_HOURS_MAX },
  hoursEn: { kind: "text", max: CONTACT_HOURS_MAX },
  addressFa: { kind: "text", max: CONTACT_ADDRESS_MAX },
  addressEn: { kind: "text", max: CONTACT_ADDRESS_MAX },
  mapsUrl: { kind: "url", max: CONTACT_MAPS_URL_MAX },
  platform: { kind: "text", max: CONTACT_LINK_PLATFORM_MAX },
  url: { kind: "url", max: CONTACT_LINK_URL_MAX },
};

/** The rule behind an error path: `email`, `socialLinks.1.platform` (a row's field), or `socialLinks` (the list). */
export function ruleOf(path: string): FieldRule {
  const parts = path.split(".");
  const field = parts[parts.length - 1]!;
  if (parts[0] === "messagingLinks" || parts[0] === "socialLinks") {
    if (parts.length === 1) return { kind: "text", max: LINK_GROUPS[parts[0]].max };
    return RULES[field] ?? { kind: "text" };
  }
  return RULES[field] ?? { kind: "text" };
}

/** The i18n key (under `admin.shopContent.errors`) and its values for one error code on one field. */
export function errorMessageOf(path: string, code: string): { key: string; values: Record<string, number> } {
  const rule = ruleOf(path);
  const values = { ...(rule.max !== undefined && { max: rule.max }), ...(rule.min !== undefined && { min: rule.min }) };
  switch (code) {
    case "required":
      return { key: "required", values };
    case "too_long":
      return { key: "tooLong", values };
    case "too_short":
      return { key: "tooShort", values };
    case "too_many":
      return { key: "tooMany", values };
    case "duplicate":
      return { key: "duplicate", values };
    case "invalid":
      return { key: `invalid.${rule.kind}`, values };
    default:
      return { key: "unknown", values };
  }
}

/** The DOM id of the control behind an error path (`contact-socialLinks-1-platform`). */
export const fieldId = (path: string) => `contact-${path.replace(/\./g, "-")}`;
