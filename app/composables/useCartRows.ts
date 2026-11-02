import type { CartLine } from "~~/shared/utils/cart";
import { useCartStore } from "~/stores/cart";

const REASON = { unavailable: "unavailable", archived: "archived", size_disabled: "sizeDisabled" } as const;

export interface CartRow {
  line: CartLine;
  name: string;
  purchasable: boolean;
  /** Message-key segment of the dimmed line's reason, or null. */
  reason: (typeof REASON)[keyof typeof REASON] | null;
  /** The current price when the availability check knows it, else the stored last-observed one. */
  price: number;
  /** The list price that belongs to `price`, when this line is showing a Promotion. */
  listPriceToman: number;
  promotionPercentage: number | null;
  priceChanged: boolean;
}

/**
 * The cart's lines as the dropdown and the cart page show them: the availability check's status and
 * current price joined to each stored line, plus the estimated subtotal of purchasable lines at current
 * prices. Read-only: the stored unit price (from when the line was added) is never rewritten here or by a quote;
 * it changes only when the line is added again.
 */
export function useCartRows() {
  const { locale } = useI18n();
  const cart = useCartStore();
  const check = useCartCheck();
  const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
  const rows = computed<CartRow[]>(() =>
    cart.lines.map((line) => {
      const result = check.byKey.value.get(`${line.perfumeId}:${line.sizeMl}`);
      const status = result?.status ?? "ok";
      const purchasable = status === "ok";
      const price = result?.priceToman ?? line.unitPriceToman;
      const fromCheck = result?.listPriceToman != null;
      return {
        line,
        name: line.name[lang.value] || line.name.fa || line.name.en,
        purchasable,
        reason: purchasable ? null : REASON[status as keyof typeof REASON],
        price,
        listPriceToman: fromCheck ? result.listPriceToman! : price === line.unitPriceToman ? (line.listPriceToman ?? price) : price,
        promotionPercentage: fromCheck ? (result.promotionPercentage ?? null) : price === line.unitPriceToman ? (line.promotionPercentage ?? null) : null,
        // A later increase shows the price-changed note. A drop a Promotion caused shows the promoted-price row instead.
        priceChanged: purchasable && result?.priceToman != null && result.priceToman !== line.unitPriceToman && !(result.priceToman < line.unitPriceToman && result.promotionPercentage != null),
      };
    }),
  );
  const subtotal = computed(() => rows.value.reduce((sum, row) => (row.purchasable ? sum + row.price * row.line.quantity : sum), 0));
  const hasUnpurchasable = computed(() => rows.value.some((row) => !row.purchasable));
  return { rows, subtotal, hasUnpurchasable, check };
}
