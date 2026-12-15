BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) OR to_regclass('public.orders') IS NOT NULL OR to_regclass('public.participants') IS NOT NULL THEN RAISE EXCEPTION 'Wrong research target'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS research.lab_sec_samples (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 protocol text NOT NULL,
 issuer text NOT NULL,
 cik text NOT NULL CHECK(cik ~ '^[0-9]{10}$'),
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(protocol,cik)
);
COMMIT;