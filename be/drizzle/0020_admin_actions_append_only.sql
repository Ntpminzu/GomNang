CREATE FUNCTION admin_actions_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'admin_actions is append-only: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER admin_actions_no_update_delete BEFORE UPDATE OR DELETE ON admin_actions
FOR EACH ROW EXECUTE FUNCTION admin_actions_block_changes();
--> statement-breakpoint
CREATE TRIGGER admin_actions_no_truncate BEFORE TRUNCATE ON admin_actions
FOR EACH STATEMENT EXECUTE FUNCTION admin_actions_block_changes();
