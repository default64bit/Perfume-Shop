import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, smallint, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt, uuidPk } from "./_helpers";
import { users } from "./identity";

// An all-products Promotion: one percentage for every published perfume. Later tickets add a target
// kind, an image and the Offers switches. The window is a pair of UTC instants.
export const promotions = pgTable(
  "promotions",
  {
    id: uuidPk(),
    titleFa: text().notNull(),
    titleEn: text().notNull(),
    percentage: smallint().notNull(),
    startsAt: timestamptz().notNull(),
    endsAt: timestamptz().notNull(),
    enabled: boolean().notNull().default(true),
    createdBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("promotions_window_idx").on(t.enabled, t.startsAt, t.endsAt),
    check(
      "promotions_titles",
      sql`btrim(${t.titleFa}) = ${t.titleFa} AND btrim(${t.titleEn}) = ${t.titleEn} AND char_length(${t.titleFa}) BETWEEN 1 AND 60 AND char_length(${t.titleEn}) BETWEEN 1 AND 60`,
    ),
    check("promotions_percentage_range", sql`${t.percentage} BETWEEN 1 AND 99`),
    check("promotions_window_order", sql`${t.startsAt} < ${t.endsAt}`),
  ],
);
