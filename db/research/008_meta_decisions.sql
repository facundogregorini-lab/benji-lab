BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) OR to_regclass('public.orders') IS NOT NULL OR to_regclass('public.participants') IS NOT NULL THEN RAISE EXCEPTION 'Wrong research target'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS research.lab_meta_decisions (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
 protocol text NOT NULL,
 evidence jsonb NOT NULL, decision jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;