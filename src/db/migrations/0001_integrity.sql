-- Integrity rules the application must not be able to bypass.

-- 1. Append-only tables: forecasts and their history, thesis conviction history,
--    score snapshots and the usage ledger reject UPDATE and DELETE.
CREATE OR REPLACE FUNCTION reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER forecasts_append_only BEFORE UPDATE OR DELETE ON forecasts
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER forecast_events_append_only BEFORE UPDATE OR DELETE ON forecast_events
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER thesis_events_append_only BEFORE UPDATE OR DELETE ON thesis_events
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER score_snapshots_append_only BEFORE UPDATE OR DELETE ON score_snapshots
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER usage_ledger_append_only BEFORE UPDATE OR DELETE ON usage_ledger
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint

-- 2. Discovery time can never move. first_seen_at is the basis for every time-cutoff replay.
CREATE OR REPLACE FUNCTION protect_first_seen() RETURNS trigger AS $$
BEGIN
  IF NEW.first_seen_at IS DISTINCT FROM OLD.first_seen_at THEN
    RAISE EXCEPTION 'documents.first_seen_at is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER documents_first_seen_immutable BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION protect_first_seen();
--> statement-breakpoint

-- 3. Forecast resolution criteria and horizon must be stated up front.
ALTER TABLE forecasts ADD CONSTRAINT forecasts_probability_range
  CHECK (probability IS NULL OR (probability >= 0 AND probability <= 1));
--> statement-breakpoint
ALTER TABLE forecasts ADD CONSTRAINT forecasts_criteria_nonempty
  CHECK (length(trim(resolution_criteria)) > 0);
--> statement-breakpoint

-- 4. Full-text search over documents (pgvector can be added later for semantic search).
ALTER TABLE documents ADD COLUMN search tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(excerpt, ''))) STORED;
--> statement-breakpoint
CREATE INDEX documents_search_idx ON documents USING gin (search);
