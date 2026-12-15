BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) OR to_regclass('public.orders') IS NOT NULL OR to_regclass('public.participants') IS NOT NULL THEN RAISE EXCEPTION 'Wrong research target'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS research.lab_panel_archives (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 object_key text NOT NULL UNIQUE,
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 calendar_hash text NOT NULL CHECK(calendar_hash ~ '^[0-9a-f]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 1000000),
 symbols jsonb NOT NULL,
 first_date date NOT NULL,last_date date NOT NULL,sessions integer NOT NULL CHECK(sessions BETWEEN 1500 AND 2200),
 observations integer NOT NULL,
 provenance jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS research.lab_quant_diagnostics (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 panel_id text NOT NULL REFERENCES research.lab_panel_archives(id),
 protocol text NOT NULL, result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;