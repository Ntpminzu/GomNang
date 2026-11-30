-- Custom SQL migration file, put your code below! --
DO $$
DECLARE
  legacy record;
BEGIN
  FOR legacy IN
    SELECT id, CASE lower(trim(unit)) WHEN 'nghìn đồng' THEN 1000 ELSE 1000000 END AS factor
    FROM need_items
    WHERE kind = 'money' AND lower(trim(unit)) IN ('nghìn đồng', 'triệu đồng')
  LOOP
    IF EXISTS (SELECT 1 FROM need_items WHERE id = legacy.id AND target_qty::numeric * legacy.factor > 9007199254740991)
      OR EXISTS (SELECT 1 FROM contributions WHERE need_item_id = legacy.id AND quantity::numeric * legacy.factor > 9007199254740991)
      OR EXISTS (SELECT 1 FROM expenses WHERE need_item_id = legacy.id AND amount::numeric * legacy.factor > 9007199254740991) THEN
      RAISE EXCEPTION 'MONEY_UNIT_OVERFLOW need_item %', legacy.id;
    END IF;
    UPDATE contributions SET quantity = quantity::numeric * legacy.factor WHERE need_item_id = legacy.id;
    UPDATE expenses SET amount = amount::numeric * legacy.factor WHERE need_item_id = legacy.id;
    UPDATE need_items SET target_qty = target_qty::numeric * legacy.factor, unit = 'VND'
      WHERE id = legacy.id;
  END LOOP;
  UPDATE need_items SET unit = 'VND' WHERE kind = 'money' AND lower(trim(unit)) = 'vnd';
  UPDATE need_items SET money_unit_review_required = true WHERE kind = 'money' AND unit <> 'VND';
END $$;
--> statement-breakpoint
CREATE FUNCTION protect_verification_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'VERIFICATION_SNAPSHOT_IMMUTABLE';
END $$;
--> statement-breakpoint
CREATE TRIGGER verification_snapshot_immutable
BEFORE UPDATE OR DELETE ON verification_submissions
FOR EACH ROW EXECUTE FUNCTION protect_verification_snapshot();
