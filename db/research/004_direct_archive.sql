BEGIN;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) OR to_regclass('public.orders') IS NOT NULL OR to_regclass('public.participants') IS NOT NULL THEN
  RAISE EXCEPTION 'Wrong database for direct research archive';
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS research.lab_direct_archives (
 dataset_hash text PRIMARY KEY CHECK(dataset_hash ~ '^[0-9a-f]{64}$'),
 symbol text NOT NULL CHECK(symbol='SPY'),
 source text NOT NULL CHECK(source='alpaca:sip:daily:all+alpaca:calendar'),
 calendar_hash text NOT NULL CHECK(calendar_hash ~ '^[0-9a-f]{64}$'),
 bucket text NOT NULL CHECK(bucket='benji-research-archive'),
 object_key text NOT NULL UNIQUE,
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 1000000),
 sessions integer NOT NULL CHECK(sessions BETWEEN 2400 AND 4000),
 first_date date NOT NULL,last_date date NOT NULL,
 status text NOT NULL CHECK(status='validated_exploratory'),
 provenance jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
