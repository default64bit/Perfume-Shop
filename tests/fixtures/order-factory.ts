import { randomUUID } from "node:crypto";
import type { Query } from "./review-factory";
import { createWalletFactory } from "./wallet-factory";

export type OrderState = "pending_payment" | "paid" | "processing" | "shipped" | "delivered" | "expired" | "cancelled" | "refunded";
export type CancellationRequestStatus = "pending" | "approved" | "rejected";

/** States an order only reaches after its payment was verified, so the schema requires `paid_at`. */
const PAID_STATES: OrderState[] = ["paid", "processing", "shipped", "delivered", "refunded"];

export interface OrderLineOptions {
  unitPriceToman?: number;
  quantity?: number;
  sizeMl?: number;
}

export interface OrderOptions {
  /** The purchaser; a new verified user is created when omitted. */
  userId?: string;
  state?: OrderState;
  /** Defaults to now for a state reached by paying and to null otherwise; pass a date for "cancelled after paying". */
  paidAt?: Date | null;
  /** One line of 100 Toman by default. Each line gets its own perfume, so lines are always distinct. */
  lines?: OrderLineOptions[];
  deliveryChargeToman?: number;
  recipient?: { givenName: string; familyName: string };
  createdAt?: Date;
}

export interface CancellationRequestOptions {
  orderId: string;
  /** The shopper who asked; defaults to the order's purchaser. */
  requestedBy?: string;
  status?: CancellationRequestStatus;
  reason?: string;
  /** The admin who decided an approved or rejected request; a new user when omitted. */
  decidedBy?: string;
}

export interface RefundOptions {
  orderId: string;
  method?: "wallet" | "bank_transfer";
  /** A completed refund carries what the schema requires of one: a ledger entry (wallet) or a destination and reference (bank). */
  completed?: boolean;
  approvedBy?: string;
}

/**
 * Order-side test data for the orders effort (orders, refunds and reconciliation specs): orders with
 * their lines, pending-payment intents and attempts, reconciliation cases, cancellation requests and
 * refunds. Rows go through the same constraints as production; state-dependent columns (`paid_at`)
 * are filled the way the schema demands so a test can ask for any state directly. Builds on the
 * wallet factory for users, attempts, cases and ledger entries.
 */
export function createOrderFactory(q: Query) {
  const wallet = createWalletFactory(q);
  let lineCount = 0;

  async function bottleSize(ml: number) {
    await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1, true) ON CONFLICT (size_ml) DO NOTHING", [ml]);
    return (await q("SELECT id FROM bottle_sizes WHERE size_ml = $1", [ml]))[0]!.id as string;
  }

  async function line(orderId: string, options: OrderLineOptions) {
    lineCount += 1;
    const unitPrice = options.unitPriceToman ?? 100;
    const quantity = options.quantity ?? 1;
    const brandId = (await q("INSERT INTO brands (name_en, search_text) VALUES ($1, '') RETURNING id", [`Factory brand ${randomUUID()}`]))[0]!.id as string;
    const perfumeId = (
      await q(
        "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, search_text) VALUES ($1,'ع','Factory perfume','d','d','both','warm','') RETURNING id",
        [brandId],
      )
    )[0]!.id as string;
    const mediaId = (
      await q("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',1000,600,800) RETURNING id", [`order-factory/${randomUUID()}.webp`])
    )[0]!.id as string;
    await q(
      `INSERT INTO order_items (order_id, perfume_id, bottle_size_id, perfume_slug, perfume_name_fa, perfume_name_en, size_ml, unit_price_toman, list_unit_price_toman, quantity, line_subtotal_toman, image_media_object_id, image_object_key)
       VALUES ($1,$2,$3,$4,'ع','Factory perfume',$5,$6,$6,$7,$8,$9,'order.webp')`,
      [orderId, perfumeId, await bottleSize(options.sizeMl ?? 50), `factory-${lineCount}`, options.sizeMl ?? 50, unitPrice, quantity, unitPrice * quantity, mediaId],
    );
  }

  /** An order of the given state with its lines. Its totals are consistent: subtotal of the lines plus the delivery charge. */
  async function order(options: OrderOptions = {}) {
    const userId = options.userId ?? (await wallet.user());
    const state = options.state ?? "pending_payment";
    const lines = options.lines ?? [{}];
    const subtotal = lines.reduce((sum, item) => sum + (item.unitPriceToman ?? 100) * (item.quantity ?? 1), 0);
    const delivery = options.deliveryChargeToman ?? 50;
    const paidAt = options.paidAt === undefined ? (PAID_STATES.includes(state) ? new Date() : null) : options.paidAt;
    const rows = await q(
      `INSERT INTO orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
         delivery_postal_code, delivery_address_text, recipient_phone, recipient_given_name, recipient_family_name, merchandise_subtotal_toman, list_subtotal_toman, discount_toman,
         delivery_base_fee_toman, free_delivery_threshold_toman, qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected,
         gift_wrap_fee_toman, payable_total_toman, paid_at, created_at)
       VALUES ($1,$2,'fa','A','B','+989120000000','Tehran','Tehran','1234567890','street','+989120000001',$3,$4,$5,$5,0,$6,999999999,$5,false,$6,false,0,$7,$8,$9)
       RETURNING id, order_number`,
      [
        userId,
        state,
        options.recipient?.givenName ?? null,
        options.recipient?.familyName ?? null,
        subtotal,
        delivery,
        subtotal + delivery,
        paidAt,
        options.createdAt ?? new Date(),
      ],
    );
    const id = rows[0]!.id as string;
    for (const item of lines) await line(id, item);
    return { id, userId, orderNumber: Number(rows[0]!.order_number), payableTotalToman: subtotal + delivery };
  }

  /** The order's payment intent (an order has at most one), 15 minutes from creation unless told otherwise. */
  async function orderIntent(options: { orderId: string; amountToman?: number; status?: "open" | "settled" | "expired" | "cancelled"; redirectCount?: number }) {
    const owner = (await q("SELECT user_id, payable_total_toman, created_at FROM orders WHERE id = $1", [options.orderId]))[0]!;
    const createdAt = owner.created_at as Date;
    const rows = await q(
      `INSERT INTO payment_intents (kind, user_id, order_id, amount_toman, locale, status, deadline_at, redirect_count, created_at)
       VALUES ('order',$1,$2,$3,'fa',$4,$5,$6,$7) RETURNING id`,
      [
        owner.user_id,
        options.orderId,
        options.amountToman ?? Number(owner.payable_total_toman),
        options.status ?? "open",
        new Date(createdAt.getTime() + 15 * 60_000),
        options.redirectCount ?? 0,
        createdAt,
      ],
    );
    return rows[0]!.id as string;
  }

  /** A cancellation request; a decided one carries the decider (and the rejection reason) the schema requires. */
  async function cancellationRequest(options: CancellationRequestOptions) {
    const status = options.status ?? "pending";
    const requestedBy = options.requestedBy ?? ((await q("SELECT user_id FROM orders WHERE id = $1", [options.orderId]))[0]!.user_id as string);
    const decided = status !== "pending";
    const decidedBy = decided ? (options.decidedBy ?? (await wallet.user())) : null;
    const rows = await q(
      `INSERT INTO order_cancellation_requests (order_id, requested_by, reason, status, decided_by, decided_at, rejection_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [options.orderId, requestedBy, options.reason ?? "changed_mind", status, decidedBy, decided ? new Date() : null, status === "rejected" ? "Already packed" : null],
    );
    return rows[0]!.id as string;
  }

  /** A full refund of the order's payable total; pending (approved, not completed) unless `completed`. */
  async function refund(options: RefundOptions) {
    const owner = (await q("SELECT user_id, payable_total_toman FROM orders WHERE id = $1", [options.orderId]))[0]!;
    const method = options.method ?? "wallet";
    const approvedBy = options.approvedBy ?? (await wallet.user());
    const amount = Number(owner.payable_total_toman);
    if (!options.completed) {
      return (
        await q("INSERT INTO order_refunds (order_id, amount_toman, method, approved_by) VALUES ($1,$2,$3,$4) RETURNING id", [options.orderId, amount, method, approvedBy])
      )[0]!.id as string;
    }
    if (method === "wallet") {
      const userId = owner.user_id as string;
      const accountId = (await wallet.accountOf(userId)) ?? (await wallet.account({ userId }));
      const entry = await wallet.post({ accountId, type: "refund_credit", amountToman: amount, orderId: options.orderId });
      return (
        await q(
          "INSERT INTO order_refunds (order_id, amount_toman, method, approved_by, completed_by, completed_at, wallet_ledger_entry_id) VALUES ($1,$2,'wallet',$3,$3,now(),$4) RETURNING id",
          [options.orderId, amount, approvedBy, entry.id],
        )
      )[0]!.id as string;
    }
    const destinationId = (
      await q("INSERT INTO refund_destinations (user_id, kind, envelope) VALUES ($1,'iban',$2) RETURNING id", [owner.user_id, Buffer.from("factory-envelope")])
    )[0]!.id as string;
    return (
      await q(
        `INSERT INTO order_refunds (order_id, amount_toman, method, refund_destination_id, approved_by, completed_by, completed_at, external_reference, transferred_on)
         VALUES ($1,$2,'bank_transfer',$3,$4,$4,now(),'BANK-REF-1',current_date) RETURNING id`,
        [options.orderId, amount, destinationId, approvedBy],
      )
    )[0]!.id as string;
  }

  return {
    user: wallet.user,
    order,
    orderIntent,
    attempt: wallet.attempt,
    reconciliationCase: wallet.reconciliationCase,
    cancellationRequest,
    refund,
  };
}
