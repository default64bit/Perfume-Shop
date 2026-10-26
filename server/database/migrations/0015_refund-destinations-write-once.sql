-- Refund destinations are write-once (refunds spec "Refund details form"): a change of details is a new row and
-- the refund points at the latest, so an old row is never updated or removed. The envelope is the only place the
-- card or IBAN lives, and an UPDATE could not rebind it to another row or user without failing its authentication
-- tag anyway; this makes the rule a database guarantee as well.
CREATE TRIGGER refund_destinations_write_once
  BEFORE UPDATE OR DELETE ON refund_destinations
  FOR EACH ROW EXECUTE FUNCTION forbid_row_mutation();
--> statement-breakpoint
CREATE TRIGGER refund_destinations_no_truncate
  BEFORE TRUNCATE ON refund_destinations
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_row_mutation();
