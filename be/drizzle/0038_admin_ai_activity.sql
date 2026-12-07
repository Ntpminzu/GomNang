ALTER TABLE "agent_interactions" ADD COLUMN "latest_terminal_kind" text;--> statement-breakpoint
ALTER TABLE "agent_interactions" ADD COLUMN "latest_terminal_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_requests" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_requests" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "agent_requests" ADD COLUMN "guard_runs" jsonb;--> statement-breakpoint
ALTER TABLE "agent_requests" ADD COLUMN "result_kind" text;--> statement-breakpoint
ALTER TABLE "agent_requests" ADD COLUMN "error_code" text;--> statement-breakpoint
ALTER TABLE "agent_interactions" ADD CONSTRAINT "agent_interaction_terminal_pair" CHECK (("agent_interactions"."latest_terminal_kind" is null and "agent_interactions"."latest_terminal_at" is null) or ("agent_interactions"."latest_terminal_kind" is not null and "agent_interactions"."latest_terminal_kind" in ('answered','committed','failed') and "agent_interactions"."latest_terminal_at" is not null));--> statement-breakpoint
ALTER TABLE "agent_requests" ADD CONSTRAINT "agent_request_duration_nonnegative" CHECK ("agent_requests"."duration_ms" >= 0);--> statement-breakpoint
UPDATE agent_interactions i
SET latest_terminal_kind = legacy.kind, latest_terminal_at = legacy.at
FROM (
  SELECT i.id,
    CASE
      WHEN i.status = 'completed' AND r.result->>'kind' = 'reply' AND r.replied_at IS NOT NULL AND (c.confirmed_at IS NULL OR r.replied_at > c.confirmed_at) THEN 'answered'
      WHEN i.status = 'completed' AND c.confirmed_at IS NOT NULL THEN 'committed'
      WHEN i.status = 'failed' AND r.outcome = 'failed' THEN 'failed'
    END AS kind,
    CASE
      WHEN i.status = 'completed' THEN greatest(CASE WHEN r.result->>'kind' = 'reply' THEN r.replied_at END, c.confirmed_at)
      WHEN i.status = 'failed' AND r.outcome = 'failed' THEN i.updated_at
    END AS at
  FROM agent_interactions i
  LEFT JOIN LATERAL (
    SELECT r.outcome, m.result, m.replied_at
    FROM agent_requests r LEFT JOIN agent_request_contents m ON m.request_id = r.id
    WHERE r.interaction_id = i.id ORDER BY r.started_at DESC, r.id DESC LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
    SELECT max(occurred_at) AS confirmed_at FROM agent_history_events
    WHERE interaction_id = i.id AND split_part(event_key, '/', 3) = 'confirm'
  ) c ON true
) legacy
WHERE i.id = legacy.id AND legacy.kind IS NOT NULL AND legacy.at IS NOT NULL;
