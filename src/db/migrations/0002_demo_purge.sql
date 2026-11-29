-- Append-only tables still reject every UPDATE, and every DELETE of a live row.
-- The only exception: deleting rows that belong to DEMO records, inside a transaction that has
-- explicitly set vcintel.demo_purge = 'on' (used by `npm run db:seed-demo -- --remove`).
CREATE OR REPLACE FUNCTION reject_mutation() RETURNS trigger AS $$
DECLARE
  purge boolean := coalesce(current_setting('vcintel.demo_purge', true), '') = 'on';
  is_demo_row boolean := false;
BEGIN
  IF TG_OP = 'DELETE' AND purge THEN
    IF TG_TABLE_NAME IN ('forecasts', 'score_snapshots') THEN
      is_demo_row := OLD.is_demo;
    ELSIF TG_TABLE_NAME = 'forecast_events' THEN
      SELECT f.is_demo INTO is_demo_row FROM forecasts f WHERE f.id = OLD.forecast_id;
    ELSIF TG_TABLE_NAME = 'thesis_events' THEN
      SELECT t.is_demo INTO is_demo_row FROM theses t WHERE t.id = OLD.thesis_id;
    END IF;
    IF coalesce(is_demo_row, false) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'table % is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;
