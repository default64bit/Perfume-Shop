// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, AUDIT_GROUPS, auditActionLabelPath, auditGroupOf, isKnownAuditAction, type KnownAuditAction } from "~~/shared/constants/audit-actions";

const root = join(__dirname, "../../..");
const load = (name: string) => JSON.parse(readFileSync(join(root, "i18n/locales", `${name}.json`), "utf8")) as Record<string, unknown>;
const lookup = (tree: Record<string, unknown>, path: string) => path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], tree);

// The registry the code writes (admin-audit-log spec "Action-key registry"), including shop content, FAQ and the five promotion actions.
const EXPECTED = [
  "product.create", "product.update", "product.publish", "product.archive", "product.restore", "product.availability",
  "brand.create", "brand.update", "brand.delete", "scent-note.create", "scent-note.update", "scent-note.delete",
  "occasion.create", "occasion.update", "occasion.delete", "bottle-size.create", "bottle-size.enable", "bottle-size.disable", "bottle-size.delete", "bottle-size.prices", "catalog.import",
  "order.start_processing", "order.ship", "order.deliver", "order.update_tracking", "order.correct_delivery",
  "cancellation_request.approve", "cancellation_request.reject", "refund.choose_bank_transfer", "refund.wallet", "refund.switch_to_wallet", "refund.record_transfer",
  "refund_destination.reveal", "reconciliation.resolve", "reconciliation.request_return_details", "wallet.adjust",
  "discount.create", "discount.update", "discount.enable", "discount.disable", "discount.delete", "promotion.create", "promotion.update", "promotion.enable", "promotion.disable", "promotion.delete", "review.verify", "review.reject", "review.hide", "shop_about.update", "shop_contact.update", "contact_message.mark_handled", "contact_message.purge",
  "faq.create", "faq.update", "faq.delete", "faq.reorder",
  "blog_category.create", "blog_category.update", "blog_category.delete",
  "blog_article.create", "blog_article.update", "blog_article.publish", "blog_article.unpublish", "blog_article.delete",
  "user.create", "user.update", "user.promote", "user.roles", "user.disable", "user.enable", "user.demote", "role.create", "role.update", "role.delete",
  "shop_settings.update_delivery", "shop_settings.update_gift_wrap", "shop_settings.update_tracking", "admin_notification_preference.update",
  "telegram-binding.subscribe", "telegram-binding.rebind", "telegram-binding.stop", "telegram-binding.invalidate", "admin_push_subscription.create", "admin_push_subscription.delete",
];

describe("audit action registry", () => {
  const en = load("en");
  const fa = load("fa");
  const keys = Object.keys(AUDIT_ACTIONS) as KnownAuditAction[];

  it("holds exactly the keys the code writes", () => {
    expect(EXPECTED).toHaveLength(85);
    expect([...keys].sort()).toEqual([...EXPECTED].sort());
  });

  it("gives every key one of the five groups with the specified counts", () => {
    for (const key of keys) expect(AUDIT_GROUPS, key).toContain(AUDIT_ACTIONS[key].group);
    const counts = Object.fromEntries(AUDIT_GROUPS.map((group) => [group, keys.filter((key) => AUDIT_ACTIONS[key].group === group).length]));
    expect(counts).toEqual({ catalog: 21, sales: 15, merchandising: 29, people: 10, system: 10 });
  });

  it("has a non-empty label in en.json and fa.json for every key, naming the key when one is missing", () => {
    for (const key of keys) {
      for (const [name, tree] of [["en", en], ["fa", fa]] as const) {
        const label = lookup(tree, auditActionLabelPath(key));
        expect(typeof label === "string" && label.trim() !== "", `${name} label of ${key}`).toBe(true);
      }
    }
  });

  it("gives every label path a lowerCamel message key, and no two keys share one", () => {
    const paths = keys.map(auditActionLabelPath);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) expect(path).toMatch(/^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/);
  });

  it("treats an unlisted key as unknown, never a group", () => {
    expect(isKnownAuditAction("policy_page.update")).toBe(false);
    expect(isKnownAuditAction("toString")).toBe(false);
    expect(auditGroupOf("policy_page.update")).toBeNull();
    expect(auditGroupOf("discount.update")).toBe("merchandising");
  });
});
