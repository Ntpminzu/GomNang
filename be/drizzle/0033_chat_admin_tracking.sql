CREATE TABLE "chat_request_contents" (
	"request_id" integer PRIMARY KEY NOT NULL,
	"message" text NOT NULL,
	"reply" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_request_contents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_requests" ADD COLUMN "stage_timings_ms" jsonb;--> statement-breakpoint
ALTER TABLE "chat_request_contents" ADD CONSTRAINT "chat_request_contents_request_id_chat_requests_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."chat_requests"("request_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_request_contents_expires_at_idx" ON "chat_request_contents" USING btree ("expires_at");--> statement-breakpoint
REVOKE ALL ON TABLE public.chat_request_contents FROM PUBLIC;--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.chat_request_contents FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.chat_request_contents FROM authenticated;
  END IF;
END $$;
