import { isProvinceKey } from "../../shared/utils/provinces";
import type { Db, Executor } from "../database/types";
import { personNameSchema } from "../../shared/schemas/account";
import {
  DISCOUNT_CODE_MAX,
  QUOTE_MAX_LINES,
  QUOTE_TTL_MS,
  type CheckoutQuote,
  type CheckoutQuoteRequest,
  type DiscountErrorCode,
  type QuoteLine,
} from "../../shared/schemas/checkout-quote";
import { discountAmount, GATEWAY_LIMITS, priceOrder, type GatewayLimits } from "../../shared/utils/checkout-pricing";
import { deliveryConfigured } from "../../shared/utils/shop-settings";
import { normalizeIranianMobile, normalizeIranianTelephone } from "../../shared/utils/phone";
import * as addresses from "../repositories/addresses.repository";
import * as cartCheck from "../repositories/catalog-cart-check.repository";
import * as quotes from "../repositories/checkout-quote.repository";
import * as settingsRepository from "../repositories/checkout-settings.repository";
import * as usersRepository from "../repositories/users.repository";
import * as ledger from "../repositories/wallet-ledger.repository";
import * as wallet from "../repositories/wallet.repository";
import {
  addressNotFound,
  cartInvalid,
  cartLineUnavailable,
  checkoutUnavailable,
  gatewayAmountTooLarge,
  giftWrapUnavailable,
  orderAmountTooSmall,
} from "../utils/domain-errors";
import { fingerprintOf, hashQuoteToken, newQuoteToken } from "../utils/quote-token";
import { priceOf as promotedPrice, winnersForPerfumes } from "./promotion-pricing";

export interface QuoteDeps {
  db: Db;
  userId: string;
  now?: () => Date;
  newToken?: () => string;
  /** The active gateway's inclusive bank-payment limits; defaults to 1,000–100,000,000 Toman. */
  gatewayLimits?: Readonly<GatewayLimits>;
}

type DiscountOutcome = { discount: NonNullable<CheckoutQuote["discount"]> & { id: string }; error: null } | { discount: null; error: NonNullable<CheckoutQuote["discountError"]> } | { discount: null; error: null };

/** What a discount code may apply to: the lines no Promotion has priced (promotions spec "Cart, quote, and discount codes"). */
interface DiscountBasis {
  /** Their subtotal at the price paid (which is the list price). */
  qualifyingToman: number;
  eligibleLineCount: number;
  lineCount: number;
}

/**
 * Evaluates the code against the subtotal of the non-promoted lines (discounts and promotions specs). A
 * failure leaves the quote priced without it and creates no reservation. Order of checks: unknown or
 * disabled, not started, ended, no eligible items, below the minimum, already used by this shopper, used
 * up. A cart whose every line is promoted is "no eligible items", never "below the minimum".
 */
async function evaluateDiscount(db: Executor, userId: string, raw: string | null | undefined, basis: DiscountBasis, now: Date, lock: boolean): Promise<DiscountOutcome> {
  const code = (raw ?? "").trim();
  if (code === "") return { discount: null, error: null };
  const fail = (failure: DiscountErrorCode, minSubtotalToman?: number): DiscountOutcome => ({ discount: null, error: { code: failure, ...(minSubtotalToman !== undefined ? { minSubtotalToman } : {}) } });
  if ([...code].length > DISCOUNT_CODE_MAX) return fail("discount_invalid");
  const row = await quotes.findDiscountByCode(db, code, lock);
  if (!row || !row.enabled) return fail("discount_invalid");
  if (now < row.startsAt) return fail("discount_not_started");
  if (now >= row.endsAt) return fail("discount_ended");
  if (basis.eligibleLineCount === 0) return fail("discount_no_eligible_items");
  if (row.minSubtotalToman !== null && basis.qualifyingToman < row.minSubtotalToman) return fail("discount_below_minimum", row.minSubtotalToman);
  if (await quotes.userHoldsDiscount(db, row.id, userId)) return fail("discount_already_used");
  if (row.maxRedemptions !== null && row.usedCount >= row.maxRedemptions) return fail("discount_used_up");
  return {
    discount: {
      id: row.id,
      code: row.code,
      percentage: row.percentage,
      amountToman: discountAmount(basis.qualifyingToman, row.percentage),
      qualifyingSubtotalToman: basis.qualifyingToman,
      appliedLineCount: basis.eligibleLineCount,
      lineCount: basis.lineCount,
    },
    error: null,
  };
}

/** The cleaned name when it is valid, else the text as typed (the quote then carries the field error). */
function cleanName(value: string): string {
  const parsed = personNameSchema.safeParse(value);
  return parsed.success ? parsed.data : value.trim();
}

function nameError(value: string): string | null {
  const parsed = personNameSchema.safeParse(value);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? "invalid");
}

export interface EvaluateContext {
  db: Executor;
  userId: string;
  now: Date;
  /** Order creation: read the wallet and the discount code under their row locks so the answer stays true until commit. */
  lock?: boolean;
  /** The active gateway's inclusive bank-payment limits; defaults to 1,000–100,000,000 Toman. */
  gatewayLimits?: Readonly<GatewayLimits>;
}

export interface Evaluation {
  /** The quote as priced; `token` and `expiresAt` are null here. */
  quote: CheckoutQuote;
  /** Null while `quote.fieldErrors` is not empty. */
  fingerprint: string | null;
  settingsRevision: number;
  pricedLines: QuoteLine[];
  address: addresses.AddressRow | null;
  discount: { id: string; code: string; percentage: number; amountToman: number; qualifyingSubtotalToman: number } | null;
  purchaser: { givenName: string; familyName: string; phone: string | null; telephone: string | null };
  /** The names and phone the order is delivered to: the Recipient card's, else the purchaser's names and the address's phone. */
  recipient: { givenName: string; familyName: string; phone: string } | null;
  locale: "fa" | "en";
}

/**
 * Prices a checkout request from authoritative data (checkout spec "The live quote is the confirmation"):
 * lines priced from current prices, the code evaluated, delivery and gift wrap applied, the wallet and bank
 * split worked out from the spendable balance, and a fingerprint of every effective input. Field problems
 * and a rejected code stay inside the quote; only unpurchasable lines, closed checkout, a foreign address or
 * the gateway limits reject it. Nothing the client sent prices anything.
 */
export async function evaluateCheckout({ db, userId, now: issuedAt, lock = false, gatewayLimits }: EvaluateContext, input: CheckoutQuoteRequest): Promise<Evaluation> {
  // The cart's own rules.
  const keys = input.lines.map((line) => `${line.perfumeId}:${line.sizeMl}`);
  if (input.lines.length === 0 || input.lines.length > QUOTE_MAX_LINES || new Set(keys).size !== keys.length || input.lines.some((line) => line.quantity < 1 || line.quantity > 5 || line.sizeMl < 1)) throw cartInvalid();

  // Ordering must be open.
  const settings = await settingsRepository.readSettingsWithRevision(db);
  if (!deliveryConfigured(settings)) throw checkoutUnavailable();
  const deliveryFeeToman = settings.deliveryFeeToman!;
  const thresholdToman = settings.freeDeliveryThresholdToman!;

  // Current prices; an unpurchasable line rejects the quote (the page sends the shopper to the cart).
  const ids = [...new Set(input.lines.map((line) => line.perfumeId))];
  const [states, prices, winners] = await Promise.all([cartCheck.perfumeStates(db, ids), cartCheck.sizePrices(db, ids), winnersForPerfumes(db, ids, issuedAt)]);
  const stateOf = new Map(states.map((state) => [state.id, state]));
  const priceOf = new Map(prices.map((price) => [`${price.perfumeId}:${price.sizeMl}`, price]));
  const unavailable: Record<string, unknown>[] = [];
  const pricedLines: QuoteLine[] = [];
  for (const line of input.lines) {
    const state = stateOf.get(line.perfumeId);
    const price = priceOf.get(`${line.perfumeId}:${line.sizeMl}`);
    const status = !state || state.status !== "published" ? "archived" : state.availability === "unavailable" ? "unavailable" : !price ? "unknown_size" : !price.enabled ? "size_disabled" : "ok";
    if (status === "unknown_size") throw cartInvalid();
    if (status !== "ok") {
      unavailable.push({ perfumeId: line.perfumeId, sizeMl: line.sizeMl, status });
      continue;
    }
    // The winner is decided here, at the quote's instant; an order decides it again inside its own transaction.
    const priced = promotedPrice(Number(price!.priceToman), winners.get(line.perfumeId) ?? null);
    const unitPriceToman = priced.unitToman;
    const changed = unitPriceToman !== line.lastSeenPriceToman;
    pricedLines.push({
      perfumeId: line.perfumeId,
      sizeMl: line.sizeMl,
      quantity: line.quantity,
      unitPriceToman,
      listUnitPriceToman: priced.listToman,
      promotion: priced.promotion ? { id: priced.promotion.id, percentage: priced.promotion.percentage, titleFa: priced.promotion.titleFa, titleEn: priced.promotion.titleEn } : null,
      lineSubtotalToman: unitPriceToman * line.quantity,
      priceChanged: changed,
      previousPriceToman: changed ? line.lastSeenPriceToman : null,
    });
  }
  if (unavailable.length > 0) throw cartLineUnavailable(unavailable);
  const merchandiseToman = pricedLines.reduce((sum, line) => sum + line.lineSubtotalToman, 0);
  const listSubtotalToman = pricedLines.reduce((sum, line) => sum + line.listUnitPriceToman * line.quantity, 0);
  const eligible = pricedLines.filter((line) => line.promotion === null);
  const basis: DiscountBasis = { qualifyingToman: eligible.reduce((sum, line) => sum + line.lineSubtotalToman, 0), eligibleLineCount: eligible.length, lineCount: pricedLines.length };

  // Gift wrap exists only while its fee is set.
  if (input.giftWrap && settings.giftWrapFeeToman === null) throw giftWrapUnavailable();

  // The saved address must be this shopper's own.
  const address = input.addressId ? await addresses.findOwned(db, userId, input.addressId) : null;
  if (input.addressId && !address) throw addressNotFound();

  // Field problems stay inside the quote.
  const fieldErrors: Record<string, string[]> = {};
  const fail = (field: string, key: string | null) => {
    if (key) fieldErrors[field] = [key];
  };
  fail("givenName", nameError(input.givenName));
  fail("familyName", nameError(input.familyName));
  const telephoneText = (input.telephone ?? "").trim();
  const telephone = telephoneText === "" ? null : normalizeIranianTelephone(telephoneText);
  fail("telephone", telephoneText !== "" && !telephone ? "invalid" : null);
  fail("addressId", address ? null : "required");
  // Defensive: the database refuses anything but a province key, so a saved address always passes.
  fail("province", !address || isProvinceKey(address.province) ? null : "invalid");
  let recipient: { givenName: string; familyName: string; phone: string } | null = null;
  if (input.recipient) {
    const phone = normalizeIranianMobile(input.recipient.phone);
    fail("recipient.givenName", nameError(input.recipient.givenName));
    fail("recipient.familyName", nameError(input.recipient.familyName));
    fail("recipient.phone", input.recipient.phone.trim() === "" ? "required" : phone ? null : "invalid_phone");
    if (Object.keys(fieldErrors).every((key) => !key.startsWith("recipient."))) {
      recipient = { givenName: cleanName(input.recipient.givenName), familyName: cleanName(input.recipient.familyName), phone: phone! };
    }
  }

  // Wallet first, then the code: the order every placement locks them in.
  const counters = lock ? await ledger.lockWallet(db, userId) : await wallet.findCounters(db, userId);
  const discount = await evaluateDiscount(db, userId, input.discountCode, basis, issuedAt, lock);
  const availableToman = (counters?.postedBalanceToman ?? 0) - (counters?.heldTotalToman ?? 0);
  const discountToman = discount.discount?.amountToman ?? 0;
  const limits: GatewayLimits = { minToman: gatewayLimits?.minToman ?? GATEWAY_LIMITS.minToman, maxToman: gatewayLimits?.maxToman ?? GATEWAY_LIMITS.maxToman };
  const priced = priceOrder(
    {
      merchandiseToman,
      discountToman,
      deliveryFeeToman,
      freeDeliveryThresholdToman: thresholdToman,
      giftWrapFeeToman: input.giftWrap ? settings.giftWrapFeeToman : null,
      availableToman,
    },
    limits,
  );
  if (!priced.ok) throw priced.code === "gateway_amount_too_large" ? gatewayAmountTooLarge(limits) : orderAmountTooSmall(limits);

  const quote: CheckoutQuote = {
    lines: pricedLines,
    merchandiseToman,
    listSubtotalToman,
    promotionSavingsToman: listSubtotalToman - merchandiseToman,
    discount: discount.discount
      ? {
          code: discount.discount.code,
          percentage: discount.discount.percentage,
          amountToman: discount.discount.amountToman,
          qualifyingSubtotalToman: discount.discount.qualifyingSubtotalToman,
          appliedLineCount: discount.discount.appliedLineCount,
          lineCount: discount.discount.lineCount,
        }
      : null,
    discountError: discount.error,
    delivery: { feeToman: deliveryFeeToman, thresholdToman, chargeToman: priced.deliveryChargeToman, free: priced.freeDelivery },
    giftWrap: { feeToman: settings.giftWrapFeeToman, selected: input.giftWrap },
    payableTotalToman: priced.payableTotalToman,
    walletContributionToman: priced.walletContributionToman,
    gatewayAmountToman: priced.gatewayAmountToman,
    gatewayLimits: limits,
    token: null,
    expiresAt: null,
    fieldErrors,
  };
  const purchaserNames = { givenName: cleanName(input.givenName), familyName: cleanName(input.familyName) };
  const hasErrors = Object.keys(fieldErrors).length > 0;
  const effectiveRecipient = hasErrors || !address ? recipient : (recipient ?? { ...purchaserNames, phone: address.recipientPhone });
  const discountInfo = discount.discount ? { id: discount.discount.id, code: discount.discount.code, percentage: discount.discount.percentage, amountToman: discount.discount.amountToman, qualifyingSubtotalToman: discount.discount.qualifyingSubtotalToman } : null;
  const base = { quote, settingsRevision: settings.revision, pricedLines, address, discount: discountInfo, locale: input.locale };
  if (hasErrors) {
    return { ...base, fingerprint: null, purchaser: { ...purchaserNames, phone: null, telephone }, recipient: effectiveRecipient };
  }

  // Bound to every effective input: a change to any of them makes the token stale (orders spec).
  const phone = (await usersRepository.findPhoneById(db, userId))?.phoneE164;
  const fingerprint = fingerprintOf({
    userId,
    purchaser: { ...purchaserNames, phone: phone ?? null, telephone },
    lines: [...pricedLines].sort((a, b) => (`${a.perfumeId}:${a.sizeMl}` < `${b.perfumeId}:${b.sizeMl}` ? -1 : 1)).map((line) => [line.perfumeId, line.sizeMl, line.quantity, line.unitPriceToman, line.listUnitPriceToman, line.promotion?.id ?? null, line.promotion?.percentage ?? null]),
    address: { id: address!.id, province: address!.province, city: address!.city, postalCode: address!.postalCode, addressText: address!.addressText, phone: address!.recipientPhone },
    recipient: effectiveRecipient,
    discount: discount.discount ? { id: discount.discount.id, percentage: discount.discount.percentage, amountToman: discount.discount.amountToman, qualifyingSubtotalToman: discount.discount.qualifyingSubtotalToman } : null,
    giftWrap: input.giftWrap ? settings.giftWrapFeeToman : null,
    delivery: { chargeToman: priced.deliveryChargeToman },
    settingsRevision: settings.revision,
    locale: input.locale,
    totals: { payable: priced.payableTotalToman, wallet: priced.walletContributionToman, gateway: priced.gatewayAmountToman },
  });
  return { ...base, fingerprint, purchaser: { ...purchaserNames, phone: phone ?? null, telephone }, recipient: effectiveRecipient };
}

/**
 * The live checkout quote: the evaluation above plus a five-minute single-use token, stored as a hash,
 * bound to the evaluation's fingerprint. A quote with field errors carries no token.
 */
export async function quoteCheckout({ db, userId, now = () => new Date(), newToken = newQuoteToken, gatewayLimits }: QuoteDeps, input: CheckoutQuoteRequest): Promise<CheckoutQuote> {
  const issuedAt = now();
  const evaluation = await evaluateCheckout({ db, userId, now: issuedAt, gatewayLimits }, input);
  if (evaluation.fingerprint === null) return evaluation.quote;
  const token = newToken();
  const expiresAt = new Date(issuedAt.getTime() + QUOTE_TTL_MS);
  await quotes.pruneExpiredQuotes(db, userId, new Date(issuedAt.getTime() - 60 * 60 * 1000));
  await quotes.insertQuote(db, { userId, tokenHash: hashQuoteToken(token), fingerprint: evaluation.fingerprint, totalToman: evaluation.quote.payableTotalToman, settingsRevision: evaluation.settingsRevision, locale: input.locale, expiresAt });
  return { ...evaluation.quote, token, expiresAt: expiresAt.toISOString() };
}
