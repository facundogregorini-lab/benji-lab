BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM research.identity WHERE singleton AND project_id='proud-mode-49586991' AND source_project_id='wild-dawn-17467669' AND schema_version=1) OR to_regclass('public.orders') IS NOT NULL OR to_regclass('public.participants') IS NOT NULL THEN RAISE EXCEPTION 'Wrong research target'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS research.lab_paired_shadow (
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{64}$'),
 shadow_id text NOT NULL REFERENCES research.lab_shadow(id),
 contract jsonb NOT NULL,registered_at timestamptz NOT NULL DEFAULT now(),
 review jsonb,reviewed_at timestamptz,
 UNIQUE(shadow_id),
 CHECK(jsonb_typeof(contract)='object')
);
COMMIT;