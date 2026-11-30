CREATE TABLE "verification_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"submission_no" integer NOT NULL,
	"submitted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"snapshot" jsonb NOT NULL,
	"rule_assessment" jsonb NOT NULL,
	CONSTRAINT "verification_submissions_no_positive" CHECK ("verification_submissions"."submission_no" > 0)
);
--> statement-breakpoint
ALTER TABLE "verification_submissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contributions" DROP CONSTRAINT "contributions_quantity_positive";--> statement-breakpoint
ALTER TABLE "expenses" DROP CONSTRAINT "expenses_amount_positive";--> statement-breakpoint
ALTER TABLE "need_items" DROP CONSTRAINT "need_items_target_positive";--> statement-breakpoint
ALTER TABLE "contributions" ALTER COLUMN "quantity" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "amount" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "need_items" ALTER COLUMN "target_qty" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "need_items" ADD COLUMN "money_unit_review_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "payout" jsonb;--> statement-breakpoint
ALTER TABLE "verification_submissions" ADD CONSTRAINT "verification_submissions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_submissions" ADD CONSTRAINT "verification_submissions_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "verification_submissions_project_no" ON "verification_submissions" USING btree ("project_id","submission_no");--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_quantity_positive" CHECK ("contributions"."quantity" > 0 AND "contributions"."quantity" <= 9007199254740991);--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive" CHECK ("expenses"."amount" > 0 AND "expenses"."amount" <= 9007199254740991);--> statement-breakpoint
ALTER TABLE "need_items" ADD CONSTRAINT "need_items_target_positive" CHECK ("need_items"."target_qty" > 0 AND "need_items"."target_qty" <= 9007199254740991);