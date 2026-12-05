CREATE TABLE "agent_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid NOT NULL,
	"last_message_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_request_contents" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_message" text NOT NULL,
	"assistant_message" text
);
--> statement-breakpoint
ALTER TABLE "agent_request_contents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_request_steps" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"steps" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_request_steps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"outcome" text DEFAULT 'running' NOT NULL,
	"tool_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD CONSTRAINT "agent_request_contents_request_id_agent_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."agent_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_request_contents" ADD CONSTRAINT "agent_request_contents_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_request_steps" ADD CONSTRAINT "agent_request_steps_request_id_agent_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."agent_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_conversations_last_message_idx" ON "agent_conversations" USING btree ("last_message_at");--> statement-breakpoint
CREATE INDEX "agent_request_contents_conversation_idx" ON "agent_request_contents" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "agent_requests_page_idx" ON "agent_requests" USING btree ("started_at" DESC NULLS LAST,"id" DESC NULLS LAST);