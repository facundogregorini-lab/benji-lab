-- Research-only schema. Apply ONLY to Neon proud-mode-49586991 / neondb.
-- No source payloads copied, no production migrations, no paid provisioning.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.participants') IS NOT NULL OR to_regclass('public.agent_runs') IS NOT NULL OR to_regclass('public.orders') IS NOT NULL THEN
  RAISE EXCEPTION 'Refusing research schema on an operational database';
 END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS research;

CREATE TABLE IF NOT EXISTS research.identity (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 project_id text NOT NULL CHECK (project_id = 'proud-mode-49586991'),
 source_project_id text NOT NULL CHECK (source_project_id = 'wild-dawn-17467669'),
 schema_version integer NOT NULL CHECK (schema_version = 1),
 installed_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO research.identity(project_id,source_project_id,schema_version) VALUES ('proud-mode-49586991','wild-dawn-17467669',1) ON CONFLICT (singleton) DO NOTHING;

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) THEN
 RAISE EXCEPTION 'Unexpected research database identity';
 END IF;
END $$;

CREATE TABLE IF NOT EXISTS research.training_history_chunks (
 dataset text NOT NULL, chunk_key text NOT NULL, source text NOT NULL,
 payload jsonb NOT NULL, observations integer NOT NULL CHECK (observations>=0),
 fetched_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(dataset,chunk_key)
);

CREATE TABLE IF NOT EXISTS research.training_history_tasks (
 dataset text NOT NULL, chunk_key text NOT NULL,
 status text NOT NULL CHECK(status IN ('pending','completed','failed','unavailable')),
 attempts integer NOT NULL DEFAULT 0, error text, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(dataset,chunk_key)
);

CREATE TABLE IF NOT EXISTS research.training_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('ed_statistical','john_daily','john_hourly','fundamental','hybrid')),
 protocol text NOT NULL, data_cutoff date NOT NULL,
 status text NOT NULL CHECK(status IN ('running','completed','failed')),
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 result jsonb, error text, ai_cost_usd numeric NOT NULL DEFAULT 0 CHECK(ai_cost_usd>=0),
 UNIQUE(kind,protocol,data_cutoff)
);

CREATE TABLE IF NOT EXISTS research.training_learnings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 run_id uuid NOT NULL REFERENCES research.training_runs(id), finding text NOT NULL,
 evidence jsonb NOT NULL, status text NOT NULL DEFAULT 'candidate' CHECK(status IN ('candidate','rejected','reviewed')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(run_id,finding)
);

CREATE TABLE IF NOT EXISTS research.training_ai_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 model text NOT NULL CHECK(model IN ('gpt-6.2-astra','gpt-6.3-astra','gpt-6.2-sol')),
 protocol text NOT NULL, evidence_hash text NOT NULL, evidence jsonb NOT NULL,
 status text NOT NULL CHECK(status IN ('running','completed','failed')),
 reserved_usd numeric NOT NULL CHECK(reserved_usd>=0),
 actual_cost_usd numeric CHECK(actual_cost_usd>=0), response_id text, review jsonb, error text,
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 UNIQUE(model,protocol,evidence_hash)
);

CREATE TABLE IF NOT EXISTS research.dataset_inventory (
 dataset text PRIMARY KEY,
 source_project_id text NOT NULL CHECK(source_project_id='wild-dawn-17467669'),
 expected_chunks integer NOT NULL CHECK(expected_chunks>=0),
 expected_observations bigint NOT NULL CHECK(expected_observations>=0),
 inventoried_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','copying','verified','blocked'))
);

CREATE TABLE IF NOT EXISTS research.chunk_verifications (
 dataset text NOT NULL, chunk_key text NOT NULL,
 source_md5 text NOT NULL CHECK(source_md5 ~ '^[0-9a-f]{32}$'),
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[0-9a-f]{64}$'),
 source_bytes bigint NOT NULL CHECK(source_bytes>=0),
 observations integer NOT NULL CHECK(observations>=0),
 verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(dataset,chunk_key),
 FOREIGN KEY(dataset,chunk_key) REFERENCES research.training_history_chunks(dataset,chunk_key)
);

CREATE TABLE IF NOT EXISTS research.archive_objects (
 dataset text NOT NULL REFERENCES research.dataset_inventory(dataset),
 object_key text NOT NULL, bucket text NOT NULL, format text NOT NULL CHECK(format IN ('parquet','json.gz')),
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 bytes bigint NOT NULL CHECK(bytes>=0), observations bigint NOT NULL CHECK(observations>=0),
 source_manifest jsonb NOT NULL, verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(bucket,object_key)
);

CREATE TABLE IF NOT EXISTS research.migration_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 dataset text NOT NULL REFERENCES research.dataset_inventory(dataset),
 status text NOT NULL CHECK(status IN ('planned','running','verified','failed','blocked')),
 estimated_transfer_bytes bigint NOT NULL CHECK(estimated_transfer_bytes>=0),
 copied_chunks integer NOT NULL DEFAULT 0 CHECK(copied_chunks>=0),
 copied_observations bigint NOT NULL DEFAULT 0 CHECK(copied_observations>=0),
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, error text
);
COMMIT;
