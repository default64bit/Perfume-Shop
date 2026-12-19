// @vitest-environment node
import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS } from "~~/shared/constants/audit-actions";
import { auditOpenLinkOf } from "~~/shared/utils/audit-links";

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const OTHER = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";

describe("Open links", () => {
  it.each([
    ["product.update", "perfume", ID, {}, "product", `/admin/products/${ID}`, "view-products", { type: "perfume", id: ID }],
    ["order.ship", "order", ID, {}, "order", `/admin/orders/${ID}`, "view-orders", { type: "order", id: ID }],
    ["refund.wallet", "order", ID, {}, "order", `/admin/orders/${ID}`, "view-orders", { type: "order", id: ID }],
    ["cancellation_request.approve", "cancellation_request", "req", { orderId: OTHER }, "order", `/admin/orders/${OTHER}`, "view-orders", { type: "order", id: OTHER }],
    ["refund_destination.reveal", "refund_destination", "dest", { orderId: OTHER }, "order", `/admin/orders/${OTHER}`, "view-orders", { type: "order", id: OTHER }],
    ["refund_destination.reveal", "order", ID, null, "order", `/admin/orders/${ID}`, "view-orders", { type: "order", id: ID }],
    ["reconciliation.resolve", "payment_reconciliation_case", ID, {}, "case", `/admin/payment-reconciliation?case=${ID}`, "view-payment-reconciliation", null],
    ["wallet.adjust", "wallet", "account", { userId: OTHER }, "wallet", `/admin/wallets/${OTHER}`, "view-wallets", { type: "user", id: OTHER }],
    ["user.disable", "user", ID, {}, "user", `/admin/users/${ID}`, "view-users", { type: "user", id: ID }],
    ["role.update", "role", ID, {}, "role", `/admin/roles/${ID}`, "view-roles", { type: "role", id: ID }],
    ["role.create", "role", ID, {}, "role", `/admin/roles/${ID}`, "view-roles", { type: "role", id: ID }],
    ["review.hide", "review", ID, {}, "review", `/admin/reviews?review=${ID}`, "moderate-reviews", null],
    ["shop_settings.update_delivery", "shop_settings", "1", {}, "settings", "/admin/shop-settings", "view-shop-settings", null],
    ["bottle-size.prices", "bottle_size", ID, {}, "prices", `/admin/bottle-sizes/${ID}/prices`, "manage-bottle-sizes", null],
    ["blog_article.create", "blog_article", ID, {}, "article", `/admin/blog/${ID}`, "manage-blog", null],
    ["blog_article.update", "blog_article", ID, {}, "article", `/admin/blog/${ID}`, "manage-blog", null],
    ["blog_article.publish", "blog_article", ID, {}, "article", `/admin/blog/${ID}`, "manage-blog", null],
    ["blog_article.unpublish", "blog_article", ID, {}, "article", `/admin/blog/${ID}`, "manage-blog", null],
  ])("%s links to its page", (action, entityType, entityId, summary, kind, path, permission, lookup) => {
    expect(auditOpenLinkOf(action, entityType, entityId, summary)).toEqual({ kind, path, permission, lookup });
  });

  it("gives no link for a delete, a list-only page, Telegram, discounts, notification settings or an unknown key", () => {
    for (const action of ["brand.create", "brand.update", "scent-note.update", "occasion.create", "bottle-size.enable", "discount.update", "discount.create", "promotion.create", "promotion.update", "promotion.delete", "telegram-binding.stop", "admin_notification_preference.update", "faq.create", "faq.update", "faq.reorder", "blog_category.create", "blog_category.update", "policy_page.update"]) {
      expect(auditOpenLinkOf(action, "x", ID, {}), action).toBeNull();
    }
    for (const action of Object.keys(AUDIT_ACTIONS).filter((key) => key.endsWith(".delete"))) expect(auditOpenLinkOf(action, "x", ID, {}), action).toBeNull();
  });

  it("gives no link without a usable id", () => {
    expect(auditOpenLinkOf("product.update", "perfume", null, {})).toBeNull();
    expect(auditOpenLinkOf("order.ship", "order", "not-a-uuid", {})).toBeNull();
    expect(auditOpenLinkOf("wallet.adjust", "wallet", "x", {})).toBeNull();
    expect(auditOpenLinkOf("cancellation_request.reject", "cancellation_request", "req", {})).toBeNull();
    expect(auditOpenLinkOf("blog_article.update", "blog_article", null, {})).toBeNull();
    expect(auditOpenLinkOf("blog_article.publish", "blog_article", "not-a-uuid", {})).toBeNull();
  });
});
