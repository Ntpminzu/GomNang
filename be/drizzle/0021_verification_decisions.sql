CREATE TABLE "verification_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"submission_no" integer,
	"decision" text NOT NULL,
	"reason" text,
	"reviewed_by" uuid NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "verification_decisions_decision_valid" CHECK ("verification_decisions"."decision" IN ('approve', 'reject')),
	CONSTRAINT "verification_decisions_reason_valid" CHECK (("verification_decisions"."decision" <> 'reject' OR ("verification_decisions"."reason" IS NOT NULL AND "verification_decisions"."reason" ~ '[^[:space:]]')) AND ("verification_decisions"."reason" IS NULL OR length("verification_decisions"."reason") <= 1000))
);
--> statement-breakpoint
ALTER TABLE "verification_decisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verification_decisions" ADD CONSTRAINT "verification_decisions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_decisions" ADD CONSTRAINT "verification_decisions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_decisions" ADD CONSTRAINT "verification_decisions_submission_fk" FOREIGN KEY ("project_id","submission_no") REFERENCES "public"."verification_submissions"("project_id","submission_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "verification_decisions_project_no" ON "verification_decisions" USING btree ("project_id","submission_no");--> statement-breakpoint
CREATE UNIQUE INDEX "verification_decisions_project_legacy" ON "verification_decisions" USING btree ("project_id") WHERE "verification_decisions"."submission_no" IS NULL;
--> statement-breakpoint
CREATE FUNCTION verification_decisions_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'verification_decisions is append-only: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER verification_decisions_no_update_delete BEFORE UPDATE OR DELETE ON verification_decisions
FOR EACH ROW EXECUTE FUNCTION verification_decisions_block_changes();
--> statement-breakpoint
CREATE TRIGGER verification_decisions_no_truncate BEFORE TRUNCATE ON verification_decisions
FOR EACH STATEMENT EXECUTE FUNCTION verification_decisions_block_changes();
