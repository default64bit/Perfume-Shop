-- 1) Role names must stay unique once they are compared ignoring case and surrounding spaces. If two
--    existing roles would collide, stop here with their names, before any index is built.
DO $$
DECLARE
  colliding text;
BEGIN
  SELECT string_agg(name_key, ', ') INTO colliding
  FROM (SELECT lower(btrim(name)) AS name_key FROM roles GROUP BY 1 HAVING count(*) > 1) AS collisions;
  IF colliding IS NOT NULL THEN
    RAISE EXCEPTION 'Role names collide after trimming and lower-casing: %. Rename them, then migrate again.', colliding
      USING ERRCODE = 'unique_violation';
  END IF;
END
$$;
--> statement-breakpoint
CREATE UNIQUE INDEX "roles_name_normalized_unique" ON "roles" USING btree (lower(btrim("name")));--> statement-breakpoint
CREATE INDEX "users_created_idx" ON "users" USING btree ("created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "discount_reservations_code_status_idx" ON "discount_reservations" USING btree ("discount_code_id","status");--> statement-breakpoint
-- 2) The super role is protected in the database as well as in the service (admin-roles spec "Super role
--    protection"): it cannot be deleted, renamed or unflagged, and none of its permission rows can be
--    deleted or changed. Inserting rows is still allowed, so the seed can grant newly added keys to it.
CREATE FUNCTION protect_super_role() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'roles' THEN
    IF TG_OP = 'DELETE' THEN
      IF OLD.is_super THEN
        RAISE EXCEPTION 'the super role cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
      END IF;
      RETURN OLD;
    END IF;
    IF OLD.is_super AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.is_super IS DISTINCT FROM OLD.is_super) THEN
      RAISE EXCEPTION 'the super role cannot be renamed or changed' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- role_permissions
  IF EXISTS (SELECT 1 FROM roles WHERE id = OLD.role_id AND is_super) THEN
    RAISE EXCEPTION 'permissions of the super role cannot be removed or changed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER roles_protect_super
  BEFORE UPDATE OR DELETE ON roles
  FOR EACH ROW EXECUTE FUNCTION protect_super_role();
--> statement-breakpoint
CREATE TRIGGER role_permissions_protect_super
  BEFORE UPDATE OR DELETE ON role_permissions
  FOR EACH ROW EXECUTE FUNCTION protect_super_role();
