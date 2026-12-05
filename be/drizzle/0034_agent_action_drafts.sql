CREATE TYPE "public"."agent_draft_status" AS ENUM('pending', 'cancelled', 'confirmed');--> statement-breakpoint
CREATE TYPE "public"."agent_draft_type" AS ENUM('create_contribution', 'report_handover', 'review_project');--> statement-breakpoint
CREATE TABLE "agent_action_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_id" uuid NOT NULL,
	"type" "agent_draft_type" NOT NULL,
	"payload" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"status" "agent_draft_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"confirmation_receipt" jsonb,
	CONSTRAINT "agent_draft_version_positive" CHECK ("agent_action_drafts"."version" > 0),
	CONSTRAINT "agent_draft_payload_valid" CHECK (("agent_action_drafts"."status" = 'pending') = ("agent_action_drafts"."payload" IS NOT NULL)),
	CONSTRAINT "agent_draft_confirmation_valid" CHECK (("agent_action_drafts"."status" = 'confirmed') = ("agent_action_drafts"."confirmed_at" IS NOT NULL) AND ("agent_action_drafts"."confirmation_receipt" IS NULL OR "agent_action_drafts"."status" = 'confirmed'))
);
--> statement-breakpoint
ALTER TABLE "agent_action_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_action_drafts" ADD CONSTRAINT "agent_action_drafts_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_drafts_actor_status_idx" ON "agent_action_drafts" USING btree ("actor_id","status","expires_at");