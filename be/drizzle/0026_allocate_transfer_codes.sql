CREATE FUNCTION allocate_project_transfer_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.project_transfer_codes (project_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION allocate_user_transfer_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.user_transfer_codes (user_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_allocate_transfer_code AFTER INSERT ON projects
FOR EACH ROW EXECUTE FUNCTION allocate_project_transfer_code();
--> statement-breakpoint
CREATE TRIGGER user_allocate_transfer_code AFTER INSERT ON users
FOR EACH ROW EXECUTE FUNCTION allocate_user_transfer_code();
--> statement-breakpoint
INSERT INTO project_transfer_codes (project_id) SELECT id FROM projects ORDER BY created_at, id ON CONFLICT (project_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO user_transfer_codes (user_id) SELECT id FROM users ORDER BY created_at, id ON CONFLICT (user_id) DO NOTHING;
