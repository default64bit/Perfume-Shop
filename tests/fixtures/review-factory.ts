import { randomUUID } from "node:crypto";

/** The raw SQL runner of the test's pool: rows as plain objects. */
export type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
export type ReviewStatus = "pending" | "verified" | "rejected" | "hidden";

export interface ReviewOptions {
  perfumeId: string;
  status?: ReviewStatus;
  ranking?: number;
  body?: string;
  /** An existing author; otherwise a new user is created with `author`. */
  userId?: string;
  author?: { givenName?: string | null; familyName?: string | null };
  /** Defaults to `createdAt` for a verified review (the schema requires one). */
  verifiedAt?: Date;
  /** The moderator of a verified, rejected or hidden review; defaults to a new factory user. */
  moderatedBy?: string;
  /** Defaults to `verifiedAt` for a verified review, otherwise `createdAt`. */
  moderatedAt?: Date;
  createdAt?: Date;
}

export interface OrderOptions {
  userId: string;
  perfumeId: string;
  bottleSizeId: string;
  state?: "pending_payment" | "paid" | "processing" | "shipped" | "delivered" | "expired" | "cancelled" | "refunded";
  /** Set when the payment was verified; pass `null` for an order that was never paid. */
  paidAt?: Date | null;
}

/**
 * Review test data (shop-page spec "Review test data"): seeds never create reviews, so tests build
 * verified, pending, rejected and hidden reviews, their authors and the orders behind a Buyer mark
 * through this factory. Phone numbers are unique per factory and never shown by the app.
 */
export function createReviewFactory(q: Query) {
  let phones = 0;

  async function user(author: { givenName?: string | null; familyName?: string | null } = {}) {
    phones += 1;
    const phone = `+98914${String(phones).padStart(7, "0")}`;
    const rows = await q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), $2, $3) RETURNING id", [
      phone,
      author.givenName ?? null,
      author.familyName ?? null,
    ]);
    return rows[0]!.id as string;
  }

  async function review(options: ReviewOptions) {
    const status = options.status ?? "verified";
    const userId = options.userId ?? (await user(options.author));
    const createdAt = options.createdAt ?? new Date();
    const verifiedAt = status === "verified" ? (options.verifiedAt ?? createdAt) : (options.verifiedAt ?? null);
    const moderated = status !== "pending";
    const moderatedBy = moderated ? (options.moderatedBy ?? (await user({ givenName: "Moderator" }))) : null;
    const moderatedAt = moderated ? (options.moderatedAt ?? verifiedAt ?? createdAt) : null;
    const rows = await q(
      "INSERT INTO reviews (user_id, perfume_id, ranking, body, status, verified_at, moderation_reason, moderated_by, moderated_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
      [userId, options.perfumeId, options.ranking ?? 5, options.body ?? "A quiet scent that stays close.", status, verifiedAt, status === "rejected" || status === "hidden" ? "test reason" : null, moderatedBy, moderatedAt, createdAt],
    );
    return { id: rows[0]!.id as string, userId };
  }

  /** An order holding one bottle of the perfume; `paidAt` stands for the verified payment. */
  async function order(options: OrderOptions) {
    const state = options.state ?? "paid";
    const paidAt = options.paidAt === undefined ? new Date() : options.paidAt;
    const mediaId = (
      await q("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',1000,600,800) RETURNING id", [`review-factory/${randomUUID()}.webp`])
    )[0]!.id as string;
    const rows = await q(
      `INSERT INTO orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
         delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman, list_subtotal_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
         qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected, gift_wrap_fee_toman, payable_total_toman, paid_at)
       VALUES ($1,$2,'fa','A','B','+989120000000','tehran','Tehran','1234567890','street','+989120000001',100,100,0,50,999999,100,false,50,false,0,150,$3) RETURNING id`,
      [options.userId, state, paidAt],
    );
    await q(
      `INSERT INTO order_items (order_id, perfume_id, bottle_size_id, perfume_slug, perfume_name_fa, perfume_name_en, size_ml, unit_price_toman, list_unit_price_toman, quantity, line_subtotal_toman, image_media_object_id, image_object_key)
       VALUES ($1,$2,$3,'slug','ن','N',10,100,100,1,100,$4,'order.webp')`,
      [rows[0]!.id, options.perfumeId, options.bottleSizeId, mediaId],
    );
    return rows[0]!.id as string;
  }

  return { user, review, order };
}
