-- Lot 4 : clés étrangères interentreprises. Aucune donnée historique n'est supprimée.
-- Les sociétés manquantes sont recréées à partir des identifiants déjà présents.

INSERT INTO "companies" ("id")
SELECT DISTINCT company_id FROM (
  SELECT company_id FROM event_categories
  UNION SELECT company_id FROM main_courante_events
  UNION SELECT company_id FROM main_courante_corrections
  UNION SELECT company_id FROM incident_cases
  UNION SELECT company_id FROM incident_actions
  UNION SELECT company_id FROM instructions
  UNION SELECT company_id FROM instruction_versions
  UNION SELECT company_id FROM instruction_acknowledgements
  UNION SELECT company_id FROM round_templates
  UNION SELECT company_id FROM round_template_versions
  UNION SELECT company_id FROM round_checkpoints
  UNION SELECT company_id FROM round_schedules
  UNION SELECT company_id FROM round_assignments
  UNION SELECT company_id FROM round_runs
  UNION SELECT company_id FROM round_scans
  UNION SELECT company_id FROM round_anomalies
  UNION SELECT company_id FROM round_idempotency
) missing
WHERE company_id IS NOT NULL
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "event_categories" DROP CONSTRAINT IF EXISTS "event_categories_company_id_fkey";
ALTER TABLE "event_categories" ADD CONSTRAINT "event_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "main_courante_events" DROP CONSTRAINT IF EXISTS "main_courante_events_company_id_fkey";
ALTER TABLE "main_courante_events" ADD CONSTRAINT "main_courante_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "main_courante_corrections" DROP CONSTRAINT IF EXISTS "main_courante_corrections_company_id_fkey";
ALTER TABLE "main_courante_corrections" ADD CONSTRAINT "main_courante_corrections_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "incident_cases" DROP CONSTRAINT IF EXISTS "incident_cases_company_id_fkey";
ALTER TABLE "incident_cases" ADD CONSTRAINT "incident_cases_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incident_cases" DROP CONSTRAINT IF EXISTS "incident_cases_event_id_fkey";
ALTER TABLE "incident_cases" ADD CONSTRAINT "incident_cases_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "main_courante_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "incident_actions" DROP CONSTRAINT IF EXISTS "incident_actions_company_id_fkey";
ALTER TABLE "incident_actions" ADD CONSTRAINT "incident_actions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "instructions" DROP CONSTRAINT IF EXISTS "instructions_company_id_fkey";
ALTER TABLE "instructions" ADD CONSTRAINT "instructions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "instruction_versions" DROP CONSTRAINT IF EXISTS "instruction_versions_company_id_fkey";
ALTER TABLE "instruction_versions" ADD CONSTRAINT "instruction_versions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "instruction_acknowledgements" DROP CONSTRAINT IF EXISTS "instruction_acknowledgements_company_id_fkey";
ALTER TABLE "instruction_acknowledgements" ADD CONSTRAINT "instruction_acknowledgements_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_templates" DROP CONSTRAINT IF EXISTS "round_templates_company_id_fkey";
ALTER TABLE "round_templates" ADD CONSTRAINT "round_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_template_versions" DROP CONSTRAINT IF EXISTS "round_template_versions_company_id_fkey";
ALTER TABLE "round_template_versions" ADD CONSTRAINT "round_template_versions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_checkpoints" DROP CONSTRAINT IF EXISTS "round_checkpoints_company_id_fkey";
ALTER TABLE "round_checkpoints" ADD CONSTRAINT "round_checkpoints_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_schedules" DROP CONSTRAINT IF EXISTS "round_schedules_company_id_fkey";
ALTER TABLE "round_schedules" ADD CONSTRAINT "round_schedules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_assignments" DROP CONSTRAINT IF EXISTS "round_assignments_company_id_fkey";
ALTER TABLE "round_assignments" ADD CONSTRAINT "round_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_runs" DROP CONSTRAINT IF EXISTS "round_runs_company_id_fkey";
ALTER TABLE "round_runs" ADD CONSTRAINT "round_runs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_scans" DROP CONSTRAINT IF EXISTS "round_scans_company_id_fkey";
ALTER TABLE "round_scans" ADD CONSTRAINT "round_scans_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_anomalies" DROP CONSTRAINT IF EXISTS "round_anomalies_company_id_fkey";
ALTER TABLE "round_anomalies" ADD CONSTRAINT "round_anomalies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "round_idempotency" DROP CONSTRAINT IF EXISTS "round_idempotency_company_id_fkey";
ALTER TABLE "round_idempotency" ADD CONSTRAINT "round_idempotency_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
