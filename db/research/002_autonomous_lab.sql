BEGIN;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) OR to_regclass('public.orders') IS NOT NULL OR to_regclass('public.participants') IS NOT NULL THEN
  RAISE EXCEPTION 'Wrong database for autonomous research';
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS research.lab_jobs (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 family_id text NOT NULL CHECK(family_id ~ '^[0-9a-f]{64}$'),
 dataset_hash text NOT NULL CHECK(dataset_hash ~ '^[0-9a-f]{64}$'),
 hypothesis_id text NOT NULL CHECK(hypothesis_id ~ '^[0-9a-f]{64}$'),
 spec jsonb NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed')),
 lease_token uuid, lease_until timestamptz, attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 result jsonb,error text, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 UNIQUE(family_id,hypothesis_id),
 CHECK(status <> 'completed' OR (result IS NOT NULL AND finished_at IS NOT NULL)),
 CHECK(status <> 'running' OR (lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS lab_jobs_queue_idx ON research.lab_jobs(status,created_at);
CREATE TABLE IF NOT EXISTS research.lab_families (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 dataset_hash text NOT NULL CHECK(dataset_hash ~ '^[0-9a-f]{64}$'),
 manifest jsonb NOT NULL, registered_at timestamptz NOT NULL DEFAULT now(),
 CHECK(jsonb_typeof(manifest)='object')
);
CREATE TABLE IF NOT EXISTS research.lab_shadow (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 family_id text NOT NULL REFERENCES research.lab_families(id),
 spec jsonb NOT NULL, registered_at timestamptz NOT NULL DEFAULT now(),
 review jsonb, reviewed_at timestamptz,
 CHECK(jsonb_typeof(spec)='object')
);
CREATE TABLE IF NOT EXISTS research.lab_findings (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 family_id text NOT NULL REFERENCES research.lab_families(id),
 evidence jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
