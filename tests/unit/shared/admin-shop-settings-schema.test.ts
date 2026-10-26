import { describe, expect, it } from "vitest";
import {
  SHOP_SETTINGS_TOMAN_CAP,
  TRACKING_PREFIX_MAX,
  deliverySaveSchema,
  giftWrapSaveSchema,
  trackingSaveSchema,
} from "../../../shared/schemas/admin-shop-settings";
import { deliveryConfigured, trackingLink } from "../../../shared/utils/shop-settings";

const expectedUpdatedAt = "2026-10-24T10:00:00.000Z";
const issues = (result: { success: boolean; error?: { issues: { path: (string | number)[]; message: string }[] } }) =>
  result.success ? [] : result.error!.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`);

// admin-shop-settings spec, "Saving, clearing and validation" (matrix S5 and the amount rules of S2).
describe("delivery save body", () => {
  const parse = (body: unknown) => deliverySaveSchema.safeParse(body);

  it("accepts a zero fee, a positive threshold and the cap", () => {
    expect(parse({ deliveryFeeToman: 0, freeDeliveryThresholdToman: 1, expectedUpdatedAt }).success).toBe(true);
    expect(parse({ deliveryFeeToman: SHOP_SETTINGS_TOMAN_CAP, freeDeliveryThresholdToman: SHOP_SETTINGS_TOMAN_CAP, expectedUpdatedAt }).success).toBe(true);
  });

  it("requires both amounts: delivery can never be cleared", () => {
    expect(issues(parse({ deliveryFeeToman: null, freeDeliveryThresholdToman: 5, expectedUpdatedAt }))).toContain("deliveryFeeToman:invalid");
    expect(issues(parse({ freeDeliveryThresholdToman: 5, expectedUpdatedAt }))).toContain("deliveryFeeToman:required");
    expect(issues(parse({ deliveryFeeToman: 5, expectedUpdatedAt }))).toContain("freeDeliveryThresholdToman:required");
  });

  it("rejects a negative fee, a threshold under 1, fractions, strings and amounts over the cap", () => {
    expect(issues(parse({ deliveryFeeToman: -1, freeDeliveryThresholdToman: 5, expectedUpdatedAt }))).toContain("deliveryFeeToman:out_of_range");
    expect(issues(parse({ deliveryFeeToman: 0, freeDeliveryThresholdToman: 0, expectedUpdatedAt }))).toContain("freeDeliveryThresholdToman:out_of_range");
    expect(issues(parse({ deliveryFeeToman: 1.5, freeDeliveryThresholdToman: 5, expectedUpdatedAt }))).toContain("deliveryFeeToman:invalid");
    expect(issues(parse({ deliveryFeeToman: "5", freeDeliveryThresholdToman: 5, expectedUpdatedAt }))).toContain("deliveryFeeToman:invalid");
    expect(issues(parse({ deliveryFeeToman: SHOP_SETTINGS_TOMAN_CAP + 1, freeDeliveryThresholdToman: 5, expectedUpdatedAt }))).toContain("deliveryFeeToman:out_of_range");
    expect(issues(parse({ deliveryFeeToman: 0, freeDeliveryThresholdToman: SHOP_SETTINGS_TOMAN_CAP + 1, expectedUpdatedAt }))).toContain("freeDeliveryThresholdToman:out_of_range");
  });

  it("needs the version the admin loaded", () => {
    expect(issues(parse({ deliveryFeeToman: 0, freeDeliveryThresholdToman: 5 }))).toContain("expectedUpdatedAt:required");
    expect(issues(parse({ deliveryFeeToman: 0, freeDeliveryThresholdToman: 5, expectedUpdatedAt: "yesterday" }))).toContain("expectedUpdatedAt:invalid");
  });
});

describe("gift-wrap save body", () => {
  const parse = (body: unknown) => giftWrapSaveSchema.safeParse(body);

  it("accepts a positive fee up to the cap, and null to turn gift wrap off", () => {
    expect(parse({ giftWrapFeeToman: 1, expectedUpdatedAt }).success).toBe(true);
    expect(parse({ giftWrapFeeToman: SHOP_SETTINGS_TOMAN_CAP, expectedUpdatedAt }).success).toBe(true);
    expect(parse({ giftWrapFeeToman: null, expectedUpdatedAt }).success).toBe(true);
  });

  it("rejects zero, negatives, fractions and amounts over the cap, and a missing field", () => {
    expect(issues(parse({ giftWrapFeeToman: 0, expectedUpdatedAt }))).toContain("giftWrapFeeToman:out_of_range");
    expect(issues(parse({ giftWrapFeeToman: -5, expectedUpdatedAt }))).toContain("giftWrapFeeToman:out_of_range");
    expect(issues(parse({ giftWrapFeeToman: 2.5, expectedUpdatedAt }))).toContain("giftWrapFeeToman:invalid");
    expect(issues(parse({ giftWrapFeeToman: SHOP_SETTINGS_TOMAN_CAP + 1, expectedUpdatedAt }))).toContain("giftWrapFeeToman:out_of_range");
    expect(parse({ expectedUpdatedAt }).success).toBe(false);
  });
});

describe("tracking save body", () => {
  const parse = (trackingUrlPrefix: unknown) => trackingSaveSchema.safeParse({ trackingUrlPrefix, expectedUpdatedAt });
  const prefixOf = (value: unknown) => {
    const result = parse(value);
    return result.success ? result.data.trackingUrlPrefix : "invalid";
  };

  it("accepts an absolute http or https prefix", () => {
    expect(prefixOf("https://tracking.post.ir/q=")).toBe("https://tracking.post.ir/q=");
    expect(prefixOf("http://tracking.post.ir/?code=")).toBe("http://tracking.post.ir/?code=");
  });

  it("clears on null, an empty string or blanks", () => {
    expect(prefixOf(null)).toBeNull();
    expect(prefixOf("")).toBeNull();
    expect(prefixOf("   ")).toBeNull();
  });

  it("trims the ends but rejects whitespace inside", () => {
    expect(prefixOf("  https://tracking.post.ir/q=  ")).toBe("https://tracking.post.ir/q=");
    expect(issues(parse("https://tracking.post.ir/q= x"))).toContain("trackingUrlPrefix:invalid");
    expect(issues(parse("https://tracking.post.ir/\tq="))).toContain("trackingUrlPrefix:invalid");
  });

  it("rejects other schemes, relative values, a missing host and non-strings", () => {
    for (const bad of ["ftp://tracking.post.ir/q=", "javascript:alert(1)", "tracking.post.ir/q=", "/q=", "https://", "https:///q=", 5, {}]) {
      expect(issues(parse(bad)), String(bad)).toContain("trackingUrlPrefix:invalid");
    }
  });

  it("allows 500 characters and rejects 501", () => {
    const base = "https://tracking.post.ir/";
    expect(prefixOf(base + "a".repeat(TRACKING_PREFIX_MAX - base.length))).toHaveLength(TRACKING_PREFIX_MAX);
    expect(issues(parse(base + "a".repeat(TRACKING_PREFIX_MAX - base.length + 1)))).toContain("trackingUrlPrefix:too_long");
  });

  it("needs the field to be present", () => {
    expect(trackingSaveSchema.safeParse({ expectedUpdatedAt }).success).toBe(false);
  });
});

describe("tracking link preview", () => {
  it("appends the URL-encoded code to the prefix", () => {
    expect(trackingLink("https://tracking.post.ir/q=", "ABC123")).toBe("https://tracking.post.ir/q=ABC123");
    expect(trackingLink("https://tracking.post.ir/q=", "RR 12/3?x")).toBe("https://tracking.post.ir/q=RR%2012%2F3%3Fx");
  });

  it("has no link without a prefix", () => {
    expect(trackingLink(null, "ABC123")).toBeNull();
  });
});

describe("delivery configured", () => {
  it("is true only when both amounts are set, and a zero fee counts as set", () => {
    expect(deliveryConfigured({ deliveryFeeToman: 0, freeDeliveryThresholdToman: 100 })).toBe(true);
    expect(deliveryConfigured({ deliveryFeeToman: null, freeDeliveryThresholdToman: 100 })).toBe(false);
    expect(deliveryConfigured({ deliveryFeeToman: 5000, freeDeliveryThresholdToman: null })).toBe(false);
    expect(deliveryConfigured({ deliveryFeeToman: null, freeDeliveryThresholdToman: null })).toBe(false);
  });
});
