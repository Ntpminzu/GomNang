ALTER TABLE "chat_requests" DROP CONSTRAINT "chat_requests_status_valid";--> statement-breakpoint
ALTER TABLE "chat_requests" ADD COLUMN "correlation_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_requests" ADD COLUMN "guard_version" text;--> statement-breakpoint
ALTER TABLE "chat_requests" ADD COLUMN "guard_metadata" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_requests_correlation_id_idx" ON "chat_requests" USING btree ("correlation_id");--> statement-breakpoint
ALTER TABLE "chat_requests" ADD CONSTRAINT "chat_requests_status_valid" CHECK ("chat_requests"."status" IN ('answered', 'refused', 'clarification', 'failed'));