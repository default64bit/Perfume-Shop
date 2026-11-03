// How an admin list shows its records (admin-shell spec "Table and card views"). Only the
// presentation changes; the page keeps the choice in memory and every list opens as a table.
export type AdminListView = "table" | "cards";

/** One labelled value on a card. `hint` is a muted second line; `ltr` keeps Latin text such as a code left to right. */
export interface AdminCardFact {
  label: string;
  value: string;
  hint?: string;
  ltr?: boolean;
}
