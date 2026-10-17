-- 1) Append-only tables. UPDATE, DELETE and TRUNCATE are rejected at the database level so that
--    neither application bugs nor the (schema-owning) application role can rewrite history.
--    Corrections are made with new compensating rows. (Notification-outbox payload purging is a
--    different table and is intentionally not covered.)
CREATE FUNCTION forbid_row_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER admin_audit_events_append_only
  BEFORE UPDATE OR DELETE ON admin_audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_row_mutation();
--> statement-breakpoint
CREATE TRIGGER admin_audit_events_no_truncate
  BEFORE TRUNCATE ON admin_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_row_mutation();
--> statement-breakpoint
CREATE TRIGGER wallet_ledger_entries_append_only
  BEFORE UPDATE OR DELETE ON wallet_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_row_mutation();
--> statement-breakpoint
CREATE TRIGGER wallet_ledger_entries_no_truncate
  BEFORE TRUNCATE ON wallet_ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_row_mutation();
--> statement-breakpoint
CREATE TRIGGER order_state_history_append_only
  BEFORE UPDATE OR DELETE ON order_state_history
  FOR EACH ROW EXECUTE FUNCTION forbid_row_mutation();
--> statement-breakpoint
CREATE TRIGGER order_state_history_no_truncate
  BEFORE TRUNCATE ON order_state_history
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_row_mutation();
--> statement-breakpoint
-- 2) Singleton / fixed structural rows. These carry NO business values: delivery fee, free-delivery
--    threshold and gift-wrap fee stay NULL (unconfigured) until an admin sets them, policy pages stay
--    unpublished, and no FAQ rows are ever created here.
INSERT INTO shop_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO shop_contact (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO shop_about (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
-- One row per fixed policy page. Adding a value to POLICY_PAGE_KEYS requires a later migration that
-- inserts its row; tests/integration/database/schema.test.ts fails if a key has no row.
INSERT INTO policy_pages (key) VALUES
  ('terms'),
  ('privacy'),
  ('delivery_and_tracking'),
  ('cancellation_and_refunds')
  ON CONFLICT (key) DO NOTHING;
