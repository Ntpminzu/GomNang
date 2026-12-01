CREATE TABLE "contribution_proofs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"contribution_id" uuid NOT NULL,
	"submission_no" integer NOT NULL,
	"original_file_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"transaction_code" text,
	"transfer_time" timestamp with time zone,
	"submitted_at" timestamp with time zone NOT NULL,
	"duplicate_image" boolean DEFAULT false NOT NULL,
	"duplicate_transaction_code" boolean DEFAULT false NOT NULL,
	CONSTRAINT "contribution_proofs_original_file_id_unique" UNIQUE("original_file_id"),
	CONSTRAINT "contribution_proofs_submission_positive" CHECK ("contribution_proofs"."submission_no" > 0),
	CONSTRAINT "contribution_proofs_sha256_valid" CHECK ("contribution_proofs"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "contribution_proofs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "money_contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"need_item_id" uuid NOT NULL,
	"contributor_id" uuid NOT NULL,
	"amount_vnd" bigint NOT NULL,
	"anonymous" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"request_fingerprint" text NOT NULL,
	CONSTRAINT "money_contributions_amount_valid" CHECK ("money_contributions"."amount_vnd" between 1 and 9007199254740991),
	CONSTRAINT "money_contributions_status_valid" CHECK ("money_contributions"."status" IN ('submitted','needs_info','rejected','withdrawn','confirmed'))
);
--> statement-breakpoint
ALTER TABLE "money_contributions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "purpose" text DEFAULT 'expense_receipt' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "money_contributions_project_id_unique" ON "money_contributions" USING btree ("project_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "files_project_id_unique" ON "files" USING btree ("project_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "need_items_project_id_unique" ON "need_items" USING btree ("project_id","id");--> statement-breakpoint
ALTER TABLE "contribution_proofs" ADD CONSTRAINT "contribution_proofs_money_same_project" FOREIGN KEY ("project_id","contribution_id") REFERENCES "public"."money_contributions"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contribution_proofs" ADD CONSTRAINT "contribution_proofs_file_same_project" FOREIGN KEY ("project_id","original_file_id") REFERENCES "public"."files"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_contributions" ADD CONSTRAINT "money_contributions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_contributions" ADD CONSTRAINT "money_contributions_contributor_id_users_id_fk" FOREIGN KEY ("contributor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_contributions" ADD CONSTRAINT "money_contributions_need_same_project" FOREIGN KEY ("project_id","need_item_id") REFERENCES "public"."need_items"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contribution_proofs_submission_unique" ON "contribution_proofs" USING btree ("contribution_id","submission_no");--> statement-breakpoint
CREATE INDEX "contribution_proofs_image_idx" ON "contribution_proofs" USING btree ("project_id","sha256");--> statement-breakpoint
CREATE INDEX "contribution_proofs_transaction_idx" ON "contribution_proofs" USING btree ("project_id","transaction_code");--> statement-breakpoint
CREATE UNIQUE INDEX "money_contributions_retry" ON "money_contributions" USING btree ("project_id","contributor_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "money_contributions_donor_idx" ON "money_contributions" USING btree ("contributor_id","submitted_at");--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_purpose_valid" CHECK ("files"."purpose" = 'expense_receipt' OR ("files"."purpose" = 'money_proof_original' AND "files"."mime" <> 'application/pdf'));
