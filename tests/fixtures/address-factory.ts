import type { Query } from "./review-factory";

export interface AddressOptions {
  userId: string;
  label?: string | null;
  province?: string;
  city?: string;
  postalCode?: string;
  addressText?: string;
  recipientPhone?: string;
  isDefault?: boolean;
  createdAt?: Date;
}

export interface AddressRecord {
  id: string;
  userId: string;
  label: string | null;
  province: string;
  city: string;
  postalCode: string;
  addressText: string;
  recipientPhone: string;
  isDefault: boolean;
}

/**
 * Saved-address test data (profile spec "Manage saved addresses"): users, addresses with valid
 * defaults, and an order whose delivery snapshot is copied from an address the way checkout does.
 * Phone numbers and postal codes are unique per factory so tests never collide.
 */
export function createAddressFactory(q: Query) {
  let users = 0;
  let addresses = 0;

  async function user(status: "active" | "disabled" = "active") {
    users += 1;
    const phone = `+98913${String(users).padStart(7, "0")}`;
    const rows = await q("INSERT INTO users (phone_e164, phone_verified_at, status) VALUES ($1, now(), $2) RETURNING id", [phone, status]);
    return rows[0]!.id as string;
  }

  /** Inserts one address directly (no cap, no automatic default), for arranging a test. */
  async function address(options: AddressOptions): Promise<AddressRecord> {
    addresses += 1;
    const record = {
      userId: options.userId,
      label: options.label === undefined ? null : options.label,
      province: options.province ?? "tehran",
      city: options.city ?? "Tehran",
      postalCode: options.postalCode ?? String(1_000_000_000 + addresses),
      addressText: options.addressText ?? `Street ${addresses}, No. ${addresses}`,
      recipientPhone: options.recipientPhone ?? `+98912${String(addresses).padStart(7, "0")}`,
      isDefault: options.isDefault ?? false,
    };
    const rows = await q(
      `INSERT INTO addresses (user_id, label, province, city, postal_code, address_text, recipient_phone, is_default, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [record.userId, record.label, record.province, record.city, record.postalCode, record.addressText, record.recipientPhone, record.isDefault, options.createdAt ?? new Date()],
    );
    return { id: rows[0]!.id as string, ...record };
  }

  /** An order whose delivery snapshot is a copy of the address, as checkout takes it. */
  async function orderFrom(saved: AddressRecord) {
    const rows = await q(
      `INSERT INTO orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
         delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman, list_subtotal_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
         qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected, gift_wrap_fee_toman, payable_total_toman)
       VALUES ($1,'pending_payment','fa','A','B','+989120000000',$2,$3,$4,$5,$6,100,100,0,50,999999,100,false,50,false,0,150) RETURNING id`,
      [saved.userId, saved.province, saved.city, saved.postalCode, saved.addressText, saved.recipientPhone],
    );
    return rows[0]!.id as string;
  }

  return { user, address, orderFrom };
}
