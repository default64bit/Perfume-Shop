// The operations an admin can attempt (audit-log spec "Failed attempts are recorded safely"): a static table keyed by
// `METHOD /api/v1/admin/<pattern>` that says which audit action, entity type and id a refused attempt is recorded
// under. The action is never derived from the URL text or the body: where one route writes several success keys
// (the refund choice, an order transition, a bulk resolve) it carries a family key that is not a success key.
// `idParam` names the route parameter holding the entity id (recorded only when it is a well-formed uuid); `fixedId`
// is for the singleton shop settings row. A mutating admin route missing here fails a repository test.
export interface AdminOperation {
  action: string;
  entityType: string;
  idParam?: string;
  fixedId?: string;
}

const op = (action: string, entityType: string, id?: string): AdminOperation => (id === undefined ? { action, entityType } : /^\d+$/.test(id) ? { action, entityType, fixedId: id } : { action, entityType, idParam: id });

export const ADMIN_API_PREFIX = "/api/v1/admin/";

export const ADMIN_OPERATIONS: Record<string, AdminOperation> = {
  // Dashboard layout, range and Chart style changes are personal preferences and are never audited as successes; only a refused attempt is recorded.
  "DELETE account/dashboard/arrangement": op("admin_dashboard_preferences.update", "admin_dashboard_preferences"),
  "PUT account/dashboard/arrangement": op("admin_dashboard_preferences.update", "admin_dashboard_preferences"),
  "PUT account/dashboard/chart-style": op("admin_dashboard_preferences.update", "admin_dashboard_preferences"),
  "PUT account/dashboard/ranges/:moduleKey": op("admin_dashboard_preferences.update", "admin_dashboard_preferences"),
  "PUT account/notification-settings": op("admin_notification_preference.update", "admin_notification_preference"),
  "POST account/push-subscriptions": op("admin_push_subscription.create", "admin_push_subscription"),
  "DELETE account/push-subscriptions": op("admin_push_subscription.delete", "admin_push_subscription"),
  "DELETE account/push-subscriptions/:id": op("admin_push_subscription.delete", "admin_push_subscription", "id"),
  // A test push is never audited as a success; only a refused attempt is recorded.
  "POST account/push-subscriptions/:id/test": op("admin_push_subscription.test", "admin_push_subscription", "id"),
  "DELETE bottle-sizes/:id": op("bottle-size.delete", "bottle_size", "id"),
  "POST bottle-sizes/:id/disable": op("bottle-size.disable", "bottle_size", "id"),
  "POST bottle-sizes/:id/enable": op("bottle-size.enable", "bottle_size", "id"),
  "PUT bottle-sizes/:id/prices": op("bottle-size.prices", "bottle_size", "id"),
  "POST bottle-sizes": op("bottle-size.create", "bottle_size"),
  "DELETE brands/:id": op("brand.delete", "brand", "id"),
  "PATCH brands/:id": op("brand.update", "brand", "id"),
  "POST brands": op("brand.create", "brand"),
  "POST blog/categories": op("blog_category.create", "blog_category"),
  "PATCH blog/categories/:id": op("blog_category.update", "blog_category", "id"),
  "DELETE blog/categories/:id": op("blog_category.delete", "blog_category", "id"),
  "POST blog/articles": op("blog_article.create", "blog_article"),
  "PATCH blog/articles/:id": op("blog_article.update", "blog_article", "id"),
  "POST blog/articles/:id/publish": op("blog_article.publish", "blog_article", "id"),
  "POST blog/articles/:id/unpublish": op("blog_article.unpublish", "blog_article", "id"),
  "DELETE blog/articles/:id": op("blog_article.delete", "blog_article", "id"),
  "POST cancellation-requests/:id/approve": op("cancellation_request.approve", "cancellation_request", "id"),
  "POST cancellation-requests/:id/reject": op("cancellation_request.reject", "cancellation_request", "id"),
  "POST catalog-import/commit": op("catalog.import_attempt", "catalog_import"),
  "POST catalog-import/preview": op("catalog.import_attempt", "catalog_import"),
  "DELETE discounts/:id": op("discount.delete", "discount", "id"),
  "POST discounts/:id/disable": op("discount.disable", "discount", "id"),
  "POST discounts/:id/enable": op("discount.enable", "discount", "id"),
  "PUT discounts/:id": op("discount.update", "discount", "id"),
  "POST discounts": op("discount.create", "discount"),
  "DELETE promotions/:id": op("promotion.delete", "promotion", "id"),
  "POST promotions/:id/disable": op("promotion.disable", "promotion", "id"),
  "POST promotions/:id/enable": op("promotion.enable", "promotion", "id"),
  "PUT promotions/:id": op("promotion.update", "promotion", "id"),
  "POST promotions": op("promotion.create", "promotion"),
  "POST promotions/preview-matches": op("promotion.create", "promotion"),
  "POST media": op("media.upload", "media"),
  "DELETE notifications/:id/read": op("notification.mark_unread", "notification", "id"),
  "POST notifications/:id/read": op("notification.mark_read", "notification", "id"),
  "POST notifications/read-all": op("notification.mark_all_read", "notification"),
  "DELETE occasions/:id": op("occasion.delete", "occasion", "id"),
  "PATCH occasions/:id": op("occasion.update", "occasion", "id"),
  "POST occasions": op("occasion.create", "occasion"),
  "POST orders/:id/delivery-corrections": op("order.correct_delivery", "order", "id"),
  "POST orders/:id/refund/complete": op("refund.record_transfer", "order", "id"),
  "POST orders/:id/refund/destination/reveal": op("refund_destination.reveal", "order", "id"),
  "POST orders/:id/refund": op("refund.choose", "order", "id"),
  "POST orders/:id/refund/switch-to-wallet": op("refund.switch_to_wallet", "order", "id"),
  "PUT orders/:id/tracking": op("order.update_tracking", "order", "id"),
  "POST orders/:id/transitions": op("order.transition", "order", "id"),
  "POST products/:id/archive": op("product.archive", "perfume", "id"),
  "POST products/:id/availability": op("product.availability", "perfume", "id"),
  "POST products/:id/publish": op("product.publish", "perfume", "id"),
  "PUT products/:id": op("product.update", "perfume", "id"),
  "POST products/:id/restore": op("product.restore", "perfume", "id"),
  "POST products": op("product.create", "perfume"),
  "POST reconciliation-cases/bulk-no-funds": op("reconciliation.bulk_resolve", "reconciliation_case"),
  "POST reconciliation-cases/:id/destination/reveal": op("refund_destination.reveal", "reconciliation_case", "id"),
  "POST reconciliation-cases/:id/request-return-details": op("reconciliation.request_return_details", "reconciliation_case", "id"),
  "POST reconciliation-cases/:id/resolve": op("reconciliation.resolve", "reconciliation_case", "id"),
  "POST reviews/:id/hide": op("review.hide", "review", "id"),
  "POST reviews/:id/reject": op("review.reject", "review", "id"),
  "POST reviews/:id/verify": op("review.verify", "review", "id"),
  "DELETE roles/:id": op("role.delete", "role", "id"),
  "PUT roles/:id": op("role.update", "role", "id"),
  "POST roles": op("role.create", "role"),
  "DELETE scent-notes/:id": op("scent-note.delete", "scent_note", "id"),
  "PATCH scent-notes/:id": op("scent-note.update", "scent_note", "id"),
  "POST scent-notes": op("scent-note.create", "scent_note"),
  "POST shop-content/faqs": op("faq.create", "faq"),
  "PUT shop-content/faqs/order": op("faq.reorder", "faq"),
  "PUT shop-content/faqs/:id": op("faq.update", "faq", "id"),
  "DELETE shop-content/faqs/:id": op("faq.delete", "faq", "id"),
  "POST shop-content/messages/:id/handle": op("contact_message.mark_handled", "contact_message", "id"),
  "PUT shop-content/about": op("shop_about.update", "shop_about", "1"),
  "PUT shop-content/contact": op("shop_contact.update", "shop_contact", "1"),
  "PUT shop-settings/delivery": op("shop_settings.update_delivery", "shop_settings", "1"),
  "PUT shop-settings/gift-wrap": op("shop_settings.update_gift_wrap", "shop_settings", "1"),
  "PUT shop-settings/tracking": op("shop_settings.update_tracking", "shop_settings", "1"),
  "POST users/:id/demote": op("user.demote", "user", "id"),
  "POST users/:id/disable": op("user.disable", "user", "id"),
  "POST users/:id/enable": op("user.enable", "user", "id"),
  "PATCH users/:id": op("user.update", "user", "id"),
  "PUT users/:id/roles": op("user.roles", "user", "id"),
  "POST users": op("user.create", "user"),
  "POST wallets/:userId/adjustments": op("wallet.adjust", "wallet", "userId"),
};

export interface MatchedOperation {
  operation: AdminOperation;
  /** The registry pattern, never the concrete URL (`/api/v1/admin/orders/:id/refund`). */
  route: string;
  params: Record<string, string>;
}

const compiled = Object.entries(ADMIN_OPERATIONS).map(([key, operation]) => {
  const [method, pattern] = key.split(" ") as [string, string];
  return { method, route: `${ADMIN_API_PREFIX}${pattern}`, segments: pattern.split("/"), operation };
});

/** The operation a request is attempting, or null for a route the registry does not know. Static segments win over parameters. */
export function findAdminOperation(method: string, path: string): MatchedOperation | null {
  if (!path.startsWith(ADMIN_API_PREFIX)) return null;
  const parts = path.slice(ADMIN_API_PREFIX.length).replace(/\/+$/, "").split("/");
  let best: (MatchedOperation & { params_: number }) | null = null;
  for (const entry of compiled) {
    if (entry.method !== method.toUpperCase() || entry.segments.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let paramCount = 0;
    const ok = entry.segments.every((segment, index) => {
      if (!segment.startsWith(":")) return segment === parts[index];
      params[segment.slice(1)] = parts[index]!;
      paramCount++;
      return true;
    });
    if (ok && (!best || paramCount < best.params_)) best = { operation: entry.operation, route: entry.route, params, params_: paramCount };
  }
  return best ? { operation: best.operation, route: best.route, params: best.params } : null;
}
