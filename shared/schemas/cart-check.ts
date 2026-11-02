import { z } from "zod";

/** Most cart lines one availability check may carry (the cart's own cap). */
export const CART_CHECK_MAX_LINES = 20;

const lineKey = z
  .string()
  .regex(/^[0-9a-fA-F-]{36}:\d{1,5}$/)
  .transform((value) => {
    const [perfumeId, ml] = value.split(":") as [string, string];
    return { perfumeId: perfumeId.toLowerCase(), sizeMl: Number(ml) };
  })
  .pipe(z.object({ perfumeId: z.string().uuid(), sizeMl: z.number().int().min(1).max(99_999) }));

/** `?lines=<perfumeId>:<ml>,<perfumeId>:<ml>`: 1 to 20 distinct lines. */
export const cartCheckQuerySchema = z.object({
  lines: z
    .string()
    .transform((value) => value.split(",").map((part) => part.trim()).filter(Boolean))
    .pipe(z.array(lineKey).min(1).max(CART_CHECK_MAX_LINES))
    .transform((lines) => [...new Map(lines.map((line) => [`${line.perfumeId}:${line.sizeMl}`, line])).values()]),
});

export const CART_LINE_STATUSES = ["ok", "unavailable", "archived", "size_disabled"] as const;
export type CartLineStatus = (typeof CART_LINE_STATUSES)[number];

export const cartCheckResultSchema = z.object({
  lines: z.array(
    z.object({
      perfumeId: z.string(),
      sizeMl: z.number().int().positive(),
      status: z.enum(CART_LINE_STATUSES),
      /** The price the shopper pays now, in integer Toman, or null when the perfume has no price in that size. */
      priceToman: z.number().int().positive().nullable(),
      /** That size's list price. Null when there is no price. */
      listPriceToman: z.number().int().positive().nullable().optional(),
      /** The winning Promotion's percentage, or null when the list price is what the shopper pays. */
      promotionPercentage: z.number().int().min(1).max(99).nullable().optional(),
    }),
  ),
});
export type CartCheckResult = z.infer<typeof cartCheckResultSchema>;
