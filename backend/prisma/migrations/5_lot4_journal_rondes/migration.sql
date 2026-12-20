-- Lot 4 : main courante, incidents, consignes et rondes.
-- Ne pas utiliser prisma db push. Les clés SQL des lots précédents sont conservées.

CREATE TABLE IF NOT EXISTS "event_categories" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "event_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "event_categories_company_id_site_id_code_key" ON "event_categories"("company_id", "site_id", "code");
CREATE INDEX IF NOT EXISTS "event_categories_company_id_idx" ON "event_categories"("company_id");

CREATE TABLE IF NOT EXISTS "main_courante_events" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agency_id" TEXT,
    "client_id" TEXT,
    "site_id" TEXT,
    "post_id" TEXT,
    "agent_id" TEXT,
    "author_user_id" TEXT NOT NULL,
    "session_id" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "description" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "declared_at" TIMESTAMP(3) NOT NULL,
    "server_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origin" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "client_visible" BOOLEAN NOT NULL DEFAULT false,
    "source_type" TEXT,
    "source_id" TEXT,
    "source_key" TEXT,
    "archived_at" TIMESTAMP(3),
    CONSTRAINT "main_courante_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "main_courante_events_company_id_source_key_key" ON "main_courante_events"("company_id", "source_key");
CREATE INDEX IF NOT EXISTS "main_courante_events_company_id_site_id_server_at_idx" ON "main_courante_events"("company_id", "site_id", "server_at");
CREATE INDEX IF NOT EXISTS "main_courante_events_company_id_agent_id_idx" ON "main_courante_events"("company_id", "agent_id");

CREATE TABLE IF NOT EXISTS "main_courante_corrections" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "author_user_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "corrected" JSONB NOT NULL,
    "server_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "main_courante_corrections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "main_courante_corrections_company_id_event_id_idx" ON "main_courante_corrections"("company_id", "event_id");
ALTER TABLE "main_courante_corrections" DROP CONSTRAINT IF EXISTS "main_courante_corrections_event_id_fkey";
ALTER TABLE "main_courante_corrections" ADD CONSTRAINT "main_courante_corrections_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "main_courante_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "incident_cases" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "site_id" TEXT,
    "post_id" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "owner_user_id" TEXT,
    "description" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'ouvert',
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "incident_cases_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "incident_cases_company_id_reference_key" ON "incident_cases"("company_id", "reference");
CREATE INDEX IF NOT EXISTS "incident_cases_company_id_status_idx" ON "incident_cases"("company_id", "status");

CREATE TABLE IF NOT EXISTS "incident_actions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "author_user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT,
    "comment" TEXT,
    "measures" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "incident_actions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "incident_actions_company_id_incident_id_idx" ON "incident_actions"("company_id", "incident_id");
ALTER TABLE "incident_actions" DROP CONSTRAINT IF EXISTS "incident_actions_incident_id_fkey";
ALTER TABLE "incident_actions" ADD CONSTRAINT "incident_actions_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incident_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "instructions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT,
    "post_id" TEXT,
    "kind" TEXT NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "ack_required" BOOLEAN NOT NULL DEFAULT false,
    "applies_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "current_version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "instructions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "instructions_company_id_site_id_idx" ON "instructions"("company_id", "site_id");

CREATE TABLE IF NOT EXISTS "instruction_versions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "instruction_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "instruction_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "instruction_versions_instruction_id_version_key" ON "instruction_versions"("instruction_id", "version");
CREATE INDEX IF NOT EXISTS "instruction_versions_company_id_idx" ON "instruction_versions"("company_id");
ALTER TABLE "instruction_versions" DROP CONSTRAINT IF EXISTS "instruction_versions_instruction_id_fkey";
ALTER TABLE "instruction_versions" ADD CONSTRAINT "instruction_versions_instruction_id_fkey" FOREIGN KEY ("instruction_id") REFERENCES "instructions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "instruction_acknowledgements" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "acknowledged_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "instruction_acknowledgements_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "instruction_acknowledgements_version_id_agent_id_key" ON "instruction_acknowledgements"("version_id", "agent_id");
CREATE INDEX IF NOT EXISTS "instruction_acknowledgements_company_id_agent_id_idx" ON "instruction_acknowledgements"("company_id", "agent_id");
ALTER TABLE "instruction_acknowledgements" DROP CONSTRAINT IF EXISTS "instruction_acknowledgements_version_id_fkey";
ALTER TABLE "instruction_acknowledgements" ADD CONSTRAINT "instruction_acknowledgements_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "instruction_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "round_templates" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "post_id" TEXT,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'actif',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "round_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "round_templates_company_id_id_key" ON "round_templates"("company_id", "id");
CREATE INDEX IF NOT EXISTS "round_templates_company_id_site_id_idx" ON "round_templates"("company_id", "site_id");

CREATE TABLE IF NOT EXISTS "round_template_versions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "rules" JSONB NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "round_template_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "round_template_versions_template_id_version_key" ON "round_template_versions"("template_id", "version");
ALTER TABLE "round_template_versions" DROP CONSTRAINT IF EXISTS "round_template_versions_template_id_fkey";
ALTER TABLE "round_template_versions" ADD CONSTRAINT "round_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "round_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "round_checkpoints" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "pointeau_id" TEXT,
    "name" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "sequence" INTEGER NOT NULL,
    "rules" JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT "round_checkpoints_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "round_checkpoints_company_id_version_id_idx" ON "round_checkpoints"("company_id", "version_id");
ALTER TABLE "round_checkpoints" DROP CONSTRAINT IF EXISTS "round_checkpoints_version_id_fkey";
ALTER TABLE "round_checkpoints" ADD CONSTRAINT "round_checkpoints_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "round_template_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "round_schedules" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "recurrence" JSONB,
    "status" TEXT NOT NULL DEFAULT 'planifiee',
    CONSTRAINT "round_schedules_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "round_schedules_company_id_site_id_idx" ON "round_schedules"("company_id", "site_id");

CREATE TABLE IF NOT EXISTS "round_assignments" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "schedule_id" TEXT,
    "template_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "assigned_by" TEXT NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "round_assignments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "round_assignments_company_id_agent_id_idx" ON "round_assignments"("company_id", "agent_id");

CREATE TABLE IF NOT EXISTS "round_runs" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "template_id" TEXT,
    "template_version" INTEGER,
    "schedule_id" TEXT,
    "assignment_id" TEXT,
    "session_id" TEXT,
    "agent_id" TEXT NOT NULL,
    "site_id" TEXT,
    "post_id" TEXT,
    "status" TEXT NOT NULL,
    "rules_snapshot" JSONB NOT NULL,
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "abandon_reason" TEXT,
    CONSTRAINT "round_runs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "round_runs_company_id_id_key" ON "round_runs"("company_id", "id");
CREATE INDEX IF NOT EXISTS "round_runs_company_id_agent_id_status_idx" ON "round_runs"("company_id", "agent_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "round_runs_one_active_per_agent" ON "round_runs"("company_id", "agent_id") WHERE "status" IN ('en_cours', 'suspendue');

CREATE TABLE IF NOT EXISTS "round_scans" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "checkpoint_id" TEXT,
    "pointeau_id" TEXT,
    "status" TEXT NOT NULL,
    "proofs" JSONB NOT NULL DEFAULT '{}',
    "captured_at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "skip_reason" TEXT,
    CONSTRAINT "round_scans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "round_scans_company_id_run_id_checkpoint_id_key" ON "round_scans"("company_id", "run_id", "checkpoint_id");
CREATE INDEX IF NOT EXISTS "round_scans_company_id_run_id_idx" ON "round_scans"("company_id", "run_id");
ALTER TABLE "round_scans" DROP CONSTRAINT IF EXISTS "round_scans_company_id_run_id_fkey";
ALTER TABLE "round_scans" ADD CONSTRAINT "round_scans_company_id_run_id_fkey" FOREIGN KEY ("company_id", "run_id") REFERENCES "round_runs"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "round_anomalies" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "author_user_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "round_anomalies_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "round_anomalies_company_id_run_id_idx" ON "round_anomalies"("company_id", "run_id");
ALTER TABLE "round_anomalies" DROP CONSTRAINT IF EXISTS "round_anomalies_company_id_run_id_fkey";
ALTER TABLE "round_anomalies" ADD CONSTRAINT "round_anomalies_company_id_run_id_fkey" FOREIGN KEY ("company_id", "run_id") REFERENCES "round_runs"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "round_idempotency" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "run_id" TEXT,
    "response" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "round_idempotency_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "round_idempotency_company_id_actor_id_operation_idempotency_key_key" ON "round_idempotency"("company_id", "actor_id", "operation", "idempotency_key");

CREATE OR REPLACE FUNCTION forbid_main_courante_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'main courante append-only';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.archived_at IS NOT NULL
       AND OLD.archived_at IS NULL
       AND NEW.id = OLD.id
       AND NEW.company_id = OLD.company_id
       AND NEW.description = OLD.description
       AND NEW.category = OLD.category
       AND NEW.origin = OLD.origin
       AND NEW.author_user_id = OLD.author_user_id THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'main courante append-only';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS main_courante_events_no_update ON "main_courante_events";
CREATE TRIGGER main_courante_events_no_update
  BEFORE UPDATE OR DELETE ON "main_courante_events"
  FOR EACH ROW EXECUTE FUNCTION forbid_main_courante_mutation();

CREATE OR REPLACE FUNCTION forbid_main_courante_correction_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'correction de main courante append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS main_courante_corrections_no_update ON "main_courante_corrections";
CREATE TRIGGER main_courante_corrections_no_update
  BEFORE UPDATE OR DELETE ON "main_courante_corrections"
  FOR EACH ROW EXECUTE FUNCTION forbid_main_courante_correction_mutation();
