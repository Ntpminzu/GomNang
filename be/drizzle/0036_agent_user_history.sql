CREATE TABLE "agent_history_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"interaction_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"event_key" text NOT NULL,
	"text" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_history_events_event_key_unique" UNIQUE("event_key")
);
--> statement-breakpoint
ALTER TABLE "agent_history_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_interactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid,
	"status" text DEFAULT 'running' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_interactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_action_drafts" ADD COLUMN "interaction_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD COLUMN "replied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD COLUMN "result" jsonb;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD COLUMN "context" jsonb;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD COLUMN "actor_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD COLUMN "client_message_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD COLUMN "input_hash" text;--> statement-breakpoint
ALTER TABLE "agent_requests" ADD COLUMN "interaction_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_history_events" ADD CONSTRAINT "agent_history_events_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_history_events" ADD CONSTRAINT "agent_history_events_interaction_id_agent_interactions_id_fk" FOREIGN KEY ("interaction_id") REFERENCES "public"."agent_interactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_interactions" ADD CONSTRAINT "agent_interactions_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_events_session_page_idx" ON "agent_history_events" USING btree ("conversation_id","occurred_at","id");--> statement-breakpoint
CREATE INDEX "agent_interaction_page_idx" ON "agent_interactions" USING btree ("updated_at","id");--> statement-breakpoint
CREATE INDEX "agent_interaction_session_idx" ON "agent_interactions" USING btree ("conversation_id");--> statement-breakpoint
ALTER TABLE "agent_action_drafts" ADD CONSTRAINT "agent_action_drafts_interaction_id_agent_interactions_id_fk" FOREIGN KEY ("interaction_id") REFERENCES "public"."agent_interactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD CONSTRAINT "agent_request_contents_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_requests" ADD CONSTRAINT "agent_requests_interaction_id_agent_interactions_id_fk" FOREIGN KEY ("interaction_id") REFERENCES "public"."agent_interactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_conversations_owner_page_idx" ON "agent_conversations" USING btree ("actor_id","last_message_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_user_message_key" ON "agent_request_contents" USING btree ("actor_id","client_message_id");--> statement-breakpoint
CREATE INDEX "agent_request_interaction_idx" ON "agent_requests" USING btree ("interaction_id");
--> statement-breakpoint
REVOKE ALL ON TABLE public.agent_history_events, public.agent_interactions FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON TABLE public.agent_history_events, public.agent_interactions FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON TABLE public.agent_history_events, public.agent_interactions FROM authenticated;
  END IF;
END $$;
