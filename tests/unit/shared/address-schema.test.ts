// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PROVINCE_KEYS } from "~~/shared/constants/provinces";
import { deliveryCorrectionBodySchema } from "~~/shared/schemas/admin-order-detail";
import { ADDRESS_LIMIT, addressInputSchema, addressUpdateSchema } from "~~/shared/schemas/address";

const valid = {
  label: "Home",
  province: "tehran",
  city: "Tehran",
  postalCode: "1234567890",
  addressText: "Valiasr St, No. 12, Unit 3",
  recipientPhone: "09121112233",
};
const errors = (value: unknown, schema: typeof addressInputSchema | typeof addressUpdateSchema = addressInputSchema) => {
  const result = schema.safeParse(value);
  return result.success ? {} : Object.fromEntries(result.error.issues.map((issue) => [issue.path.join(".") || "body", issue.message]));
};

describe("addressInputSchema", () => {
  it("accepts a full address and returns the canonical values", () => {
    expect(addressInputSchema.parse(valid)).toEqual({ ...valid, recipientPhone: "+989121112233" });
  });

  it("makes the label optional and treats a blank label as none", () => {
    const { label: _label, ...without } = valid;
    expect(addressInputSchema.parse(without).label).toBeNull();
    expect(addressInputSchema.parse({ ...valid, label: "   " }).label).toBeNull();
    expect(addressInputSchema.parse({ ...valid, label: null }).label).toBeNull();
    expect(addressInputSchema.parse({ ...valid, label: "  Office  " }).label).toBe("Office");
  });

  it("trims text and keeps any script", () => {
    const parsed = addressInputSchema.parse({ ...valid, province: " tehran ", city: " ونک ", addressText: " خیابان ولیعصر، پلاک ۱۲ " });
    expect(parsed).toMatchObject({ province: "tehran", city: "ونک", addressText: "خیابان ولیعصر، پلاک ۱۲" });
  });

  it("holds the limits: label 30, city 60, address text 300 characters", () => {
    expect(addressInputSchema.safeParse({ ...valid, label: "a".repeat(30), city: "c".repeat(60), addressText: "t".repeat(300) }).success).toBe(true);
    expect(errors({ ...valid, label: "a".repeat(31) })).toEqual({ label: "too_long" });
    expect(errors({ ...valid, city: "c".repeat(61) })).toEqual({ city: "too_long" });
    expect(errors({ ...valid, addressText: "t".repeat(301) })).toEqual({ addressText: "too_long" });
    // Characters, not UTF-16 units.
    expect(addressInputSchema.safeParse({ ...valid, label: "𠮷".repeat(30) }).success).toBe(true);
  });

  it("takes only one of the 31 province keys, otherwise invalid on province", () => {
    expect(PROVINCE_KEYS).toHaveLength(31);
    for (const key of PROVINCE_KEYS) expect(addressInputSchema.safeParse({ ...valid, province: key }).success, key).toBe(true);
    for (const value of ["Tehran", "تهران", "Khorasan", "tehran-province", 12, null]) expect(errors({ ...valid, province: value }), String(value)).toEqual({ province: "invalid" });
    expect(errors({ ...valid, province: "   " })).toEqual({ province: "required" });
    expect(errors({ province: "Tehran" }, addressUpdateSchema)).toEqual({ province: "invalid" });
  });

  it.each(["province", "city", "addressText", "postalCode", "recipientPhone"])("requires %s", (field) => {
    expect(errors({ ...valid, [field]: "   " })[field]).toBeDefined();
    const { [field as keyof typeof valid]: _gone, ...without } = valid;
    expect(errors(without)[field]).toBe("required");
  });

  it("normalizes Persian and Arabic-Indic digits and separators in the postal code to ten ASCII digits", () => {
    for (const postalCode of ["۱۲۳۴۵۶۷۸۹۰", "١٢٣٤٥٦٧٨٩٠", "12345 67890", " 1234-567890 "]) {
      expect(addressInputSchema.parse({ ...valid, postalCode }).postalCode, postalCode).toBe("1234567890");
    }
  });

  it.each(["123456789", "12345678901", "12345abcde", "۱۲۳"])("rejects the postal code %j", (postalCode) => {
    expect(errors({ ...valid, postalCode })).toEqual({ postalCode: "invalid_postal_code" });
  });

  it("accepts an Iranian mobile in any supported format and stores +989XXXXXXXXX", () => {
    for (const recipientPhone of ["09121112233", "+989121112233", "00989121112233", "۰۹۱۲ ۱۱۱ ۲۲۳۳", "9121112233"]) {
      expect(addressInputSchema.parse({ ...valid, recipientPhone }).recipientPhone, recipientPhone).toBe("+989121112233");
    }
  });

  it.each(["02112345678", "+982112345678", "0912111223", "09121112233 4", "abc", "+441234567890"])("rejects the non-mobile phone %j (no landlines in v1)", (recipientPhone) => {
    expect(errors({ ...valid, recipientPhone })).toEqual({ recipientPhone: "invalid_phone" });
  });

  it("rejects control characters in the single-line fields but lets the address text span lines", () => {
    expect(errors({ ...valid, city: "Teh\u0000ran" })).toEqual({ city: "control_characters" });
    expect(errors({ ...valid, label: "Ho\tme" })).toEqual({ label: "control_characters" });
    expect(errors({ ...valid, city: "Te\nhran" })).toEqual({ city: "control_characters" });
    expect(addressInputSchema.parse({ ...valid, addressText: "Street 1\r\nUnit 3" }).addressText).toBe("Street 1\nUnit 3");
    expect(errors({ ...valid, addressText: "Street\u0007 1" })).toEqual({ addressText: "control_characters" });
  });

  it("refuses keys that are not address fields, such as the default flag or the owner", () => {
    for (const extra of [{ isDefault: true }, { userId: "someone" }, { id: "x" }]) expect(errors({ ...valid, ...extra }), JSON.stringify(extra)).toHaveProperty("body");
  });

  it("caps an account at ten saved addresses", () => {
    expect(ADDRESS_LIMIT).toBe(10);
  });
});

describe("addressUpdateSchema", () => {
  it("accepts any subset of fields, cleaned the same way", () => {
    expect(addressUpdateSchema.parse({ city: " Karaj " })).toEqual({ city: "Karaj" });
    expect(addressUpdateSchema.parse({ postalCode: "۱۲۳۴۵۶۷۸۹۰", recipientPhone: "09121112233" })).toEqual({ postalCode: "1234567890", recipientPhone: "+989121112233" });
  });

  it("clears the label with null or a blank value", () => {
    expect(addressUpdateSchema.parse({ label: null })).toEqual({ label: null });
    expect(addressUpdateSchema.parse({ label: "  " })).toEqual({ label: null });
  });

  it("needs at least one field and refuses unknown keys", () => {
    expect(errors({}, addressUpdateSchema)).toHaveProperty("body");
    expect(errors({ isDefault: true }, addressUpdateSchema)).toHaveProperty("body");
    expect(errors({ city: "Karaj", userId: "x" }, addressUpdateSchema)).toHaveProperty("body");
  });

  it("still rejects an invalid value, naming the field", () => {
    expect(errors({ postalCode: "123" }, addressUpdateSchema)).toEqual({ postalCode: "invalid_postal_code" });
    expect(errors({ province: "" }, addressUpdateSchema)).toEqual({ province: "required" });
  });
});

describe("deliveryCorrectionBodySchema", () => {
  const { label: _label, ...place } = valid;
  const correction = { recipientGivenName: "Sara", recipientFamilyName: "Rad", ...place, reason: "Shopper called" };
  it("stores a province key and refuses anything else, like an address", () => {
    expect(deliveryCorrectionBodySchema.safeParse({ ...correction, province: "fars" }).success).toBe(true);
    for (const province of ["Fars", "فارس", "", "Shiraz"]) {
      const result = deliveryCorrectionBodySchema.safeParse({ ...correction, province });
      expect(result.success).toBe(false);
      expect(!result.success && result.error.issues.map((issue) => issue.path.join(".") + ":" + issue.message)).toEqual([province === "" ? "province:required" : "province:invalid"]);
    }
  });
});
