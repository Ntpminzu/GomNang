CREATE TABLE "project_change_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"before" jsonb NOT NULL,
	"proposed" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"reason" text,
	CONSTRAINT "project_change_requests_status_valid" CHECK ("project_change_requests"."status" IN ('pending', 'approved', 'rejected', 'withdrawn')),
	CONSTRAINT "project_change_requests_decision_consistent" CHECK ((
    ("project_change_requests"."status" = 'pending' AND "project_change_requests"."decided_at" IS NULL AND "project_change_requests"."decided_by" IS NULL AND "project_change_requests"."reason" IS NULL) OR
    ("project_change_requests"."status" <> 'pending' AND "project_change_requests"."decided_at" IS NOT NULL AND "project_change_requests"."decided_by" IS NOT NULL)
  ) AND ("project_change_requests"."status" <> 'rejected' OR ("project_change_requests"."reason" IS NOT NULL AND "project_change_requests"."reason" ~ '[^[:space:]]'))
    AND ("project_change_requests"."reason" IS NULL OR length("project_change_requests"."reason") <= 1000))
);
--> statement-breakpoint
ALTER TABLE "project_change_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_payout_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"bank_code" text NOT NULL,
	"account_name" text NOT NULL,
	"account_number" text NOT NULL,
	"approved_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"changed" boolean DEFAULT false NOT NULL,
	"verification_decision_id" uuid,
	"change_request_id" uuid,
	CONSTRAINT "project_payout_versions_verification_decision_id_unique" UNIQUE("verification_decision_id"),
	CONSTRAINT "project_payout_versions_change_request_id_unique" UNIQUE("change_request_id"),
	CONSTRAINT "project_payout_versions_source" CHECK (num_nonnulls("project_payout_versions"."verification_decision_id", "project_payout_versions"."change_request_id") = 1
    AND (NOT "project_payout_versions"."changed" OR "project_payout_versions"."change_request_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "project_payout_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_change_requests" ADD CONSTRAINT "project_change_requests_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_change_requests" ADD CONSTRAINT "project_change_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_change_requests" ADD CONSTRAINT "project_change_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payout_versions" ADD CONSTRAINT "project_payout_versions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "verification_decisions_project_id_unique" ON "verification_decisions" USING btree ("project_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_change_requests_project_id_unique" ON "project_change_requests" USING btree ("project_id","id");--> statement-breakpoint
ALTER TABLE "project_payout_versions" ADD CONSTRAINT "project_payout_versions_verification_fk" FOREIGN KEY ("project_id","verification_decision_id") REFERENCES "public"."verification_decisions"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payout_versions" ADD CONSTRAINT "project_payout_versions_change_fk" FOREIGN KEY ("project_id","change_request_id") REFERENCES "public"."project_change_requests"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_change_requests_project_created" ON "project_change_requests" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_change_requests_one_pending" ON "project_change_requests" USING btree ("project_id") WHERE "project_change_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "project_payout_versions_approved" ON "project_payout_versions" USING btree ("project_id","approved_at");
