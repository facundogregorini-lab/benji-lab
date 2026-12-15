BEGIN;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) OR to_regclass('public.orders') IS NOT NULL OR to_regclass('public.participants') IS NOT NULL THEN
  RAISE EXCEPTION 'Wrong database for research data admission';
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS research.lab_data_manifests (
 dataset_hash text NOT NULL CHECK(dataset_hash ~ '^[0-9a-f]{64}$'),
 symbol text NOT NULL,
 source text NOT NULL,
 inventory_dataset text NOT NULL REFERENCES research.dataset_inventory(dataset),
 calendar_hash text NOT NULL CHECK(calendar_hash ~ '^[0-9a-f]{64}$'),
 provenance jsonb NOT NULL CHECK(jsonb_typeof(provenance)='object'),
 approved_by text NOT NULL CHECK(length(trim(approved_by))>0),
 approved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(dataset_hash,symbol,source)
);
COMMIT;
