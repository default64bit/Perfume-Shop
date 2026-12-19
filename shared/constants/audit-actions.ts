// The one place that knows what audit action keys mean (admin-audit-log spec "Action-key registry"): each
// key's side-menu group. Labels are vue-i18n messages at `admin.auditLog.actions.<lowerCamel key>`
// (`shop_settings.update_delivery` -> `shopSettingsUpdateDelivery`, since message keys are lowerCamel).
// Stored keys are never renamed, so the mixed hyphens and underscores stay. A key that is not here is shown raw under "Other", never hidden.
export const AUDIT_GROUPS = ["catalog", "sales", "merchandising", "people", "system"] as const;
export type AuditGroup = (typeof AUDIT_GROUPS)[number];

export const AUDIT_ACTIONS = {
  "product.create": { group: "catalog" },
  "product.update": { group: "catalog" },
  "product.publish": { group: "catalog" },
  "product.archive": { group: "catalog" },
  "product.restore": { group: "catalog" },
  "product.availability": { group: "catalog" },
  "brand.create": { group: "catalog" },
  "brand.update": { group: "catalog" },
  "brand.delete": { group: "catalog" },
  "scent-note.create": { group: "catalog" },
  "scent-note.update": { group: "catalog" },
  "scent-note.delete": { group: "catalog" },
  "occasion.create": { group: "catalog" },
  "occasion.update": { group: "catalog" },
  "occasion.delete": { group: "catalog" },
  "bottle-size.create": { group: "catalog" },
  "bottle-size.enable": { group: "catalog" },
  "bottle-size.disable": { group: "catalog" },
  "bottle-size.delete": { group: "catalog" },
  "bottle-size.prices": { group: "catalog" },
  "catalog.import": { group: "catalog" },
  "order.start_processing": { group: "sales" },
  "order.ship": { group: "sales" },
  "order.deliver": { group: "sales" },
  "order.update_tracking": { group: "sales" },
  "order.correct_delivery": { group: "sales" },
  "cancellation_request.approve": { group: "sales" },
  "cancellation_request.reject": { group: "sales" },
  "refund.choose_bank_transfer": { group: "sales" },
  "refund.wallet": { group: "sales" },
  "refund.switch_to_wallet": { group: "sales" },
  "refund.record_transfer": { group: "sales" },
  "refund_destination.reveal": { group: "sales" },
  "reconciliation.resolve": { group: "sales" },
  "reconciliation.request_return_details": { group: "sales" },
  "wallet.adjust": { group: "sales" },
  "discount.create": { group: "merchandising" },
  "discount.update": { group: "merchandising" },
  "discount.enable": { group: "merchandising" },
  "discount.disable": { group: "merchandising" },
  "discount.delete": { group: "merchandising" },
  "promotion.create": { group: "merchandising" },
  "promotion.update": { group: "merchandising" },
  "promotion.enable": { group: "merchandising" },
  "promotion.disable": { group: "merchandising" },
  "promotion.delete": { group: "merchandising" },
  "review.verify": { group: "merchandising" },
  "review.reject": { group: "merchandising" },
  "review.hide": { group: "merchandising" },
  "shop_about.update": { group: "merchandising" },
  "shop_contact.update": { group: "merchandising" },
  "contact_message.mark_handled": { group: "merchandising" },
  "contact_message.purge": { group: "merchandising" },
  "faq.create": { group: "merchandising" },
  "faq.update": { group: "merchandising" },
  "faq.delete": { group: "merchandising" },
  "faq.reorder": { group: "merchandising" },
  "blog_category.create": { group: "merchandising" },
  "blog_category.update": { group: "merchandising" },
  "blog_category.delete": { group: "merchandising" },
  "blog_article.create": { group: "merchandising" },
  "blog_article.update": { group: "merchandising" },
  "blog_article.publish": { group: "merchandising" },
  "blog_article.unpublish": { group: "merchandising" },
  "blog_article.delete": { group: "merchandising" },
  "user.create": { group: "people" },
  "user.update": { group: "people" },
  "user.promote": { group: "people" },
  "user.roles": { group: "people" },
  "user.disable": { group: "people" },
  "user.enable": { group: "people" },
  "user.demote": { group: "people" },
  "role.create": { group: "people" },
  "role.update": { group: "people" },
  "role.delete": { group: "people" },
  "shop_settings.update_delivery": { group: "system" },
  "shop_settings.update_gift_wrap": { group: "system" },
  "shop_settings.update_tracking": { group: "system" },
  "admin_notification_preference.update": { group: "system" },
  "telegram-binding.subscribe": { group: "system" },
  "telegram-binding.rebind": { group: "system" },
  "telegram-binding.stop": { group: "system" },
  "telegram-binding.invalidate": { group: "system" },
  "admin_push_subscription.create": { group: "system" },
  "admin_push_subscription.delete": { group: "system" },
} as const satisfies Record<string, { group: AuditGroup }>;
export type KnownAuditAction = keyof typeof AUDIT_ACTIONS;

export function isKnownAuditAction(action: string): action is KnownAuditAction {
  return Object.hasOwn(AUDIT_ACTIONS, action);
}

/** The group of a stored action key, or null for an unknown key (shown as "Other"). */
export function auditGroupOf(action: string): AuditGroup | null {
  return isKnownAuditAction(action) ? AUDIT_ACTIONS[action].group : null;
}

/** The vue-i18n path of a known action's label. */
export function auditActionLabelPath(action: KnownAuditAction): string {
  const [first = "", ...rest] = action.split(/[._-]/);
  return `admin.auditLog.actions.${first}${rest.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")}`;
}

/** The exact keys a group selects: the Action group filter is derived from the registry, never a second list. */
export const auditKeysOfGroup = (group: AuditGroup): KnownAuditAction[] => (Object.keys(AUDIT_ACTIONS) as KnownAuditAction[]).filter((key) => AUDIT_ACTIONS[key].group === group);
