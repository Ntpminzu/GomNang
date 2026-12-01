-- Use only the latest recorded approval that has an immutable submission to compare.
WITH approved AS (
  SELECT DISTINCT ON (d.project_id) d.project_id, d.id, d.reviewed_at, s.snapshot -> 'payout' AS payout
  FROM verification_decisions d
  JOIN verification_submissions s
    ON s.project_id = d.project_id AND s.submission_no = d.submission_no
  WHERE d.decision = 'approve'
  ORDER BY d.project_id, d.submission_no DESC
)
INSERT INTO project_payout_versions (project_id, bank_code, account_name, account_number, approved_at, verification_decision_id)
SELECT a.project_id, a.payout ->> 'bankCode', a.payout ->> 'accountName', a.payout ->> 'accountNumber', a.reviewed_at, a.id
FROM approved a
JOIN projects p ON p.id = a.project_id AND p.payout = a.payout
WHERE p.status IN ('published', 'in_progress', 'completed', 'cancelled') AND p.deleted_at IS NULL
  AND a.payout ->> 'bankCode' IN ('VCB', 'BIDV', 'VTB', 'AGR', 'TCB', 'MB', 'ACB', 'VPB')
  AND jsonb_typeof(a.payout -> 'accountName') = 'string'
  AND jsonb_typeof(a.payout -> 'accountNumber') = 'string'
  AND length(trim(a.payout ->> 'accountName')) BETWEEN 1 AND 100
  AND length(trim(a.payout ->> 'accountNumber')) BETWEEN 1 AND 50
  AND a.payout ->> 'accountName' !~ '[[:cntrl:]]'
  AND a.payout ->> 'accountNumber' !~ '[[:cntrl:]]'
ON CONFLICT (verification_decision_id) DO NOTHING;
--> statement-breakpoint
CREATE FUNCTION preserve_project_change_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Project payout and change history cannot be deleted or truncated';
  END IF;
  IF TG_TABLE_NAME = 'project_payout_versions' THEN
    RAISE EXCEPTION 'Approved payout versions are immutable';
  END IF;
  IF OLD.status <> 'pending' OR NEW.status = 'pending' OR
    (NEW.id, NEW.project_id, NEW.requested_by, NEW.created_at, NEW.before, NEW.proposed)
      IS DISTINCT FROM (OLD.id, OLD.project_id, OLD.requested_by, OLD.created_at, OLD.before, OLD.proposed) THEN
    RAISE EXCEPTION 'Only a pending project change decision may be recorded';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_change_history_update_delete BEFORE UPDATE OR DELETE ON project_change_requests
FOR EACH ROW EXECUTE FUNCTION preserve_project_change_history();
--> statement-breakpoint
CREATE TRIGGER project_change_history_truncate BEFORE TRUNCATE ON project_change_requests
FOR EACH STATEMENT EXECUTE FUNCTION preserve_project_change_history();
--> statement-breakpoint
CREATE TRIGGER project_payout_history_update_delete BEFORE UPDATE OR DELETE ON project_payout_versions
FOR EACH ROW EXECUTE FUNCTION preserve_project_change_history();
--> statement-breakpoint
CREATE TRIGGER project_payout_history_truncate BEFORE TRUNCATE ON project_payout_versions
FOR EACH STATEMENT EXECUTE FUNCTION preserve_project_change_history();
