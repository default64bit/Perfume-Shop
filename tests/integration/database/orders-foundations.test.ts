// @vitest-environment node
import { expect, it } from "vitest";
import { createOrderFactory } from "../../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "../support/catalog-fixtures";

// Migration 0013 (orders effort slice 1): the columns and indexes the later slices rely on, checked
// against a database built from the committed migration chain.
dbSuite("orders-foundations migration", () => {
  const fx = useCatalogFixtures();

  const columns = async (table: string) =>
    new Map(
      (await fx.q("SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = $1", [table])).map((row) => [row.column_name as string, row]),
    );
  const indexDefinition = async (name: string) => (await fx.q("SELECT indexdef FROM pg_indexes WHERE indexname = $1", [name]))[0]?.indexdef as string | undefined;

  it("adds nullable recipient names to orders and to delivery corrections", async () => {
    for (const table of ["orders", "order_delivery_corrections"]) {
      const found = await columns(table);
      for (const name of ["recipient_given_name", "recipient_family_name"]) {
        expect(found.get(name), `${table}.${name}`).toMatchObject({ data_type: "text", is_nullable: "YES" });
      }
    }
  });

  it("adds a transfer date to order refunds and a return-details request and transfer date to reconciliation cases", async () => {
    expect((await columns("order_refunds")).get("transferred_on")).toMatchObject({ data_type: "date", is_nullable: "YES" });
    const cases = await columns("payment_reconciliation_cases");
    expect(cases.get("return_details_requested_at")).toMatchObject({ data_type: "timestamp with time zone", is_nullable: "YES" });
    expect(cases.get("transferred_on")).toMatchObject({ data_type: "date", is_nullable: "YES" });
  });

  it("indexes the open-order limit, keyset order, both phones and the paid queue", async () => {
    expect(await indexDefinition("orders_user_state_idx")).toContain("(user_id, state)");
    expect(await indexDefinition("orders_created_idx")).toContain("(created_at, id)");
    expect(await indexDefinition("orders_purchaser_phone_idx")).toContain("(purchaser_phone_snapshot)");
    expect(await indexDefinition("orders_recipient_phone_idx")).toContain("(recipient_phone)");
    const paid = await indexDefinition("orders_paid_queue_idx");
    expect(paid).toContain("(created_at, id)");
    expect(paid).toMatch(/WHERE \(?\(?state\)?::text = 'paid'|WHERE \(state = 'paid'/);
  });

  it("keeps the hourly-limit index on user and creation time", async () => {
    expect(await indexDefinition("orders_user_recent_idx")).toContain("(user_id, created_at DESC");
  });

  it("stores a recipient name on an order and a transfer date on a completed bank refund", async () => {
    const { order, refund } = createOrderFactory(fx.q);
    const created = await order({ state: "cancelled", paidAt: new Date(), recipient: { givenName: "Sara", familyName: "Ahmadi" } });
    await refund({ orderId: created.id, method: "bank_transfer", completed: true });
    const row = (await fx.q("SELECT recipient_given_name, recipient_family_name FROM orders WHERE id = $1", [created.id]))[0]!;
    expect(row).toEqual({ recipient_given_name: "Sara", recipient_family_name: "Ahmadi" });
    expect((await fx.q("SELECT transferred_on FROM order_refunds WHERE order_id = $1", [created.id]))[0]!.transferred_on).toBeInstanceOf(Date);
  });
});
