// The browser-local cart as pure functions (shop-page spec "Cart store", cart spec). The Pinia store
// owns state and storage; everything that decides lives here so it can be tested without a browser.

export const CART_KEY = "perfume-shop:cart:v1";
export const CART_VERSION = 1;
export const CART_MAX_QUANTITY = 5;
/** An inferred bound that also caps the availability check (shop-page spec "Cart store"). */
export const CART_MAX_LINES = 20;
/** The cart expires this long after its most recent save. */
export const CART_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const bilingual = (value: unknown): value is { fa: string; en: string } =>
  !!value && typeof value === "object" && typeof (value as { fa?: unknown }).fa === "string" && typeof (value as { en?: unknown }).en === "string";

export interface CartLine {
  perfumeId: string;
  slug: string;
  name: { fa: string; en: string };
  image: { url: string; alt: { fa: string; en: string }; width: number; height: number };
  sizeMl: number;
  /** The unit price last seen, in integer Toman. Informational: the server recalculates at checkout. */
  unitPriceToman: number;
  /** The list price of this size when the line was added. Absent on a cart saved before Promotions. */
  listPriceToman?: number;
  /** The Promotion percentage shown with the line, when one applied at add time. */
  promotionPercentage?: number | null;
  quantity: number;
}

export interface StoredCart {
  v: typeof CART_VERSION;
  savedAt: number;
  lines: CartLine[];
}

const positiveInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;
const sameLine = (a: Pick<CartLine, "perfumeId" | "sizeMl">, b: Pick<CartLine, "perfumeId" | "sizeMl">) => a.perfumeId === b.perfumeId && a.sizeMl === b.sizeMl;

/** A stored line made safe: a bad shape is dropped (null) and a quantity outside 1 to 5 is clamped. */
function sanitizeLine(raw: unknown): CartLine | null {
  if (!raw || typeof raw !== "object") return null;
  const line = raw as Record<string, unknown>;
  const image = line.image as Record<string, unknown> | undefined;
  if (typeof line.perfumeId !== "string" || !line.perfumeId) return null;
  if (typeof line.slug !== "string" || !line.slug) return null;
  if (!bilingual(line.name)) return null;
  if (!image || typeof image.url !== "string" || !image.url || !bilingual(image.alt) || !positiveInt(image.width) || !positiveInt(image.height)) return null;
  if (!positiveInt(line.sizeMl) || !positiveInt(line.unitPriceToman)) return null;
  if (typeof line.quantity !== "number" || !Number.isFinite(line.quantity)) return null;
  const quantity = Math.min(CART_MAX_QUANTITY, Math.max(1, Math.trunc(line.quantity)));
  const percentage = line.promotionPercentage;
  return {
    perfumeId: line.perfumeId,
    slug: line.slug,
    name: { fa: line.name.fa, en: line.name.en },
    image: { url: image.url, alt: { fa: image.alt.fa, en: image.alt.en }, width: image.width, height: image.height },
    sizeMl: line.sizeMl,
    unitPriceToman: line.unitPriceToman,
    ...(positiveInt(line.listPriceToman) ? { listPriceToman: line.listPriceToman } : {}),
    ...(typeof percentage === "number" && Number.isInteger(percentage) && percentage >= 1 && percentage <= 99 ? { promotionPercentage: percentage } : {}),
    quantity,
  };
}

export type ParsedCart = { status: "ok"; lines: CartLine[] } | { status: "empty" } | { status: "expired" } | { status: "corrupt" };

/**
 * Reads the stored value. Missing is `empty`; unparseable JSON, a foreign shape or another version is
 * `corrupt` (discarded silently); a cart last saved seven days ago or more is `expired` and loads as
 * empty. Valid lines are kept (quantities clamped to 1 to 5), invalid and duplicate lines are dropped,
 * and no more than 20 are kept.
 */
export function parseCart(raw: string | null | undefined, now: number): ParsedCart {
  if (raw === null || raw === undefined) return { status: "empty" };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { status: "corrupt" };
  }
  if (!value || typeof value !== "object") return { status: "corrupt" };
  const stored = value as Record<string, unknown>;
  if (stored.v !== CART_VERSION || typeof stored.savedAt !== "number" || !Number.isFinite(stored.savedAt) || !Array.isArray(stored.lines)) return { status: "corrupt" };
  if (now - stored.savedAt >= CART_TTL_MS) return { status: "expired" };
  const lines: CartLine[] = [];
  for (const candidate of stored.lines) {
    const line = sanitizeLine(candidate);
    if (line && !lines.some((kept) => sameLine(kept, line))) lines.push(line);
  }
  return { status: "ok", lines: lines.slice(0, CART_MAX_LINES) };
}

/** The value to store; every save resets the seven-day expiry through `savedAt`. */
export const serializeCart = (lines: CartLine[], now: number): string => JSON.stringify({ v: CART_VERSION, savedAt: now, lines } satisfies StoredCart);

export type AddOutcome = "added" | "incremented" | "unavailable" | "max" | "full";
export type NewLine = Omit<CartLine, "quantity">;

/**
 * Adds one bottle (shop-page spec "Add to cart rules and errors"). An unavailable perfume changes
 * nothing; an existing perfume-size pair is incremented up to 5 (then nothing changes); a new pair
 * starts at 1 unless the cart already holds 20 lines. The price of an existing line is refreshed to
 * the newly observed one.
 */
export function addToLines(lines: CartLine[], item: NewLine, unavailable: boolean): { lines: CartLine[]; outcome: AddOutcome } {
  if (unavailable) return { lines, outcome: "unavailable" };
  const existing = lines.find((line) => sameLine(line, item));
  if (existing) {
    if (existing.quantity >= CART_MAX_QUANTITY) return { lines, outcome: "max" };
    return {
      lines: lines.map((line) =>
        line === existing
          ? { ...line, quantity: line.quantity + 1, unitPriceToman: item.unitPriceToman, listPriceToman: item.listPriceToman, promotionPercentage: item.promotionPercentage }
          : line,
      ),
      outcome: "incremented",
    };
  }
  if (lines.length >= CART_MAX_LINES) return { lines, outcome: "full" };
  return { lines: [...lines, { ...item, quantity: 1 }], outcome: "added" };
}

/** One more of an existing line, up to 5 (the quantity control). */
export function incrementLine(lines: CartLine[], key: Pick<CartLine, "perfumeId" | "sizeMl">): { lines: CartLine[]; outcome: "incremented" | "max" | "missing" } {
  const existing = lines.find((line) => sameLine(line, key));
  if (!existing) return { lines, outcome: "missing" };
  if (existing.quantity >= CART_MAX_QUANTITY) return { lines, outcome: "max" };
  return { lines: lines.map((line) => (line === existing ? { ...line, quantity: line.quantity + 1 } : line)), outcome: "incremented" };
}

/** One fewer; at quantity 1 the whole line is removed (the trash control). Never below 1 otherwise. */
export function decrementLine(lines: CartLine[], key: Pick<CartLine, "perfumeId" | "sizeMl">): CartLine[] {
  return lines.flatMap((line) => (!sameLine(line, key) ? [line] : line.quantity <= 1 ? [] : [{ ...line, quantity: line.quantity - 1 }]));
}

export const removeLine = (lines: CartLine[], key: Pick<CartLine, "perfumeId" | "sizeMl">): CartLine[] => lines.filter((line) => !sameLine(line, key));

/** Total bottles: the sum of quantities, lines that are no longer purchasable included. */
export const totalBottles = (lines: CartLine[]): number => lines.reduce((sum, line) => sum + line.quantity, 0);

export const CART_BADGE_CAP = 99;
/** The badge shows nothing at 0 and "99+" above 99 (the maximum count is 100). */
export const badgeValue = (count: number): { count: number; capped: boolean } | null => (count <= 0 ? null : { count: Math.min(count, CART_BADGE_CAP), capped: count > CART_BADGE_CAP });
