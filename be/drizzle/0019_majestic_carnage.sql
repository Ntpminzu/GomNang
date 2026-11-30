CREATE TABLE "admin_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"action" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor_name" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"target_name" text NOT NULL,
	"reason" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_actions_action_valid" CHECK ("admin_actions"."action" IN ('project_hidden', 'project_restored', 'verifier_created')),
	CONSTRAINT "admin_actions_target_valid" CHECK (("admin_actions"."action" IN ('project_hidden', 'project_restored') AND "admin_actions"."target_type" = 'project') OR ("admin_actions"."action" = 'verifier_created' AND "admin_actions"."target_type" = 'user')),
	CONSTRAINT "admin_actions_reason_valid" CHECK (length(trim("admin_actions"."reason")) BETWEEN 10 AND 1000)
);
--> statement-breakpoint
ALTER TABLE "admin_actions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "hidden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "hidden_by" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "hidden_reason" text;--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_actions_at_idx" ON "admin_actions" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "admin_actions_target_idx" ON "admin_actions" USING btree ("target_type","target_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_hidden_by_users_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_moderation_consistent" CHECK (("projects"."hidden_at" IS NULL AND "projects"."hidden_by" IS NULL AND "projects"."hidden_reason" IS NULL) OR ("projects"."hidden_at" IS NOT NULL AND "projects"."hidden_by" IS NOT NULL AND "projects"."hidden_reason" IS NOT NULL AND length(trim("projects"."hidden_reason")) BETWEEN 10 AND 1000));