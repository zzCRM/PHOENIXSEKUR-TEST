-- Lot 9 planning et RH. Convention : préfixe aNN après a10.
-- Ne pas renommer les migrations déjà appliquées.

ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "planning_status" TEXT NOT NULL DEFAULT 'brouillon';
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'manuel';
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "realized" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "version_id" TEXT;
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "published_at" TIMESTAMP(3);
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "required_qualification" TEXT;

CREATE TABLE "hr_employment_contracts" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "time_mode" TEXT NOT NULL,
    "starts_on" TIMESTAMP(3) NOT NULL,
    "ends_on" TIMESTAMP(3),
    "weekly_minutes" INTEGER NOT NULL,
    "classification" TEXT,
    "coefficient" TEXT,
    "hourly_rate_cents" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'actif',
    "legal_document" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_employment_contracts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_employment_contracts_company_id_id_key" ON "hr_employment_contracts"("company_id", "id");
CREATE INDEX "hr_employment_contracts_company_id_agent_id_idx" ON "hr_employment_contracts"("company_id", "agent_id");
ALTER TABLE "hr_employment_contracts" ADD CONSTRAINT "hr_employment_contracts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_employment_contracts" ADD CONSTRAINT "hr_employment_contracts_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_employment_contracts" ADD CONSTRAINT "hr_employment_contracts_kind_check" CHECK ("kind" IN ('cdi', 'cdd'));
ALTER TABLE "hr_employment_contracts" ADD CONSTRAINT "hr_employment_contracts_time_mode_check" CHECK ("time_mode" IN ('temps_plein', 'temps_partiel'));
ALTER TABLE "hr_employment_contracts" ADD CONSTRAINT "hr_employment_contracts_legal_document_check" CHECK ("legal_document" = false);

CREATE TABLE "hr_contract_amendments" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "contract_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "hourly_rate_cents" INTEGER,
    "weekly_minutes" INTEGER,
    "classification" TEXT,
    "coefficient" TEXT,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_contract_amendments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_contract_amendments_company_id_id_key" ON "hr_contract_amendments"("company_id", "id");
CREATE INDEX "hr_contract_amendments_company_id_contract_id_effective_from_idx" ON "hr_contract_amendments"("company_id", "contract_id", "effective_from");
ALTER TABLE "hr_contract_amendments" ADD CONSTRAINT "hr_contract_amendments_contract_fkey" FOREIGN KEY ("company_id", "contract_id") REFERENCES "hr_employment_contracts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "hr_professional_cards" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "activities" JSONB NOT NULL DEFAULT '[]',
    "issued_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "declaration_status" TEXT NOT NULL DEFAULT 'declaree',
    "verification_status" TEXT NOT NULL DEFAULT 'non_verifiee',
    "cnaps_checked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_professional_cards_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_professional_cards_company_id_id_key" ON "hr_professional_cards"("company_id", "id");
CREATE INDEX "hr_professional_cards_company_id_agent_id_idx" ON "hr_professional_cards"("company_id", "agent_id");
ALTER TABLE "hr_professional_cards" ADD CONSTRAINT "hr_professional_cards_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_professional_cards" ADD CONSTRAINT "hr_professional_cards_cnaps_check" CHECK ("cnaps_checked" = false);

CREATE TABLE "hr_training_records" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "qualification_id" TEXT,
    "kind" TEXT NOT NULL,
    "obtained_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3),
    "validity_rule" TEXT NOT NULL,
    "verification_status" TEXT NOT NULL DEFAULT 'declaree',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_training_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_training_records_company_id_id_key" ON "hr_training_records"("company_id", "id");
CREATE INDEX "hr_training_records_company_id_agent_id_idx" ON "hr_training_records"("company_id", "agent_id");
ALTER TABLE "hr_training_records" ADD CONSTRAINT "hr_training_records_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "hr_agent_availabilities" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'disponible',
    CONSTRAINT "hr_agent_availabilities_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "hr_agent_availabilities_company_id_agent_id_idx" ON "hr_agent_availabilities"("company_id", "agent_id");
ALTER TABLE "hr_agent_availabilities" ADD CONSTRAINT "hr_agent_availabilities_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "hr_leave_requests" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'demandee',
    "reason" TEXT,
    "medical" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_leave_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_leave_requests_company_id_id_key" ON "hr_leave_requests"("company_id", "id");
CREATE INDEX "hr_leave_requests_company_id_agent_id_idx" ON "hr_leave_requests"("company_id", "agent_id");
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_medical_check" CHECK ("medical" = false);

CREATE TABLE "hr_absence_records" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3),
    "justified" BOOLEAN NOT NULL DEFAULT false,
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_absence_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_absence_records_company_id_id_key" ON "hr_absence_records"("company_id", "id");
CREATE INDEX "hr_absence_records_company_id_agent_id_idx" ON "hr_absence_records"("company_id", "agent_id");
ALTER TABLE "hr_absence_records" ADD CONSTRAINT "hr_absence_records_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "hr_labor_rule_versions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "article" TEXT NOT NULL,
    "applied_from" TIMESTAMP(3) NOT NULL,
    "scope" TEXT NOT NULL,
    "exceptions" TEXT,
    "conditions" TEXT,
    "version" TEXT NOT NULL,
    "validation" TEXT NOT NULL,
    "imperative" BOOLEAN NOT NULL DEFAULT false,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_labor_rule_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_labor_rule_versions_company_id_code_version_key" ON "hr_labor_rule_versions"("company_id", "code", "version");
CREATE UNIQUE INDEX "hr_labor_rule_versions_company_id_id_key" ON "hr_labor_rule_versions"("company_id", "id");

CREATE TABLE "hr_work_time_policies" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "daily_max_minutes" INTEGER NOT NULL DEFAULT 600,
    "weekly_max_minutes" INTEGER NOT NULL DEFAULT 2880,
    "daily_rest_minutes" INTEGER NOT NULL DEFAULT 660,
    "weekly_rest_minutes" INTEGER NOT NULL DEFAULT 2100,
    "derogation_12h" BOOLEAN NOT NULL DEFAULT false,
    "pause_paid" BOOLEAN NOT NULL DEFAULT false,
    "rounding" TEXT NOT NULL DEFAULT 'half_up_cent',
    "rule_version_id" TEXT,
    CONSTRAINT "hr_work_time_policies_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_work_time_policies_company_id_key" ON "hr_work_time_policies"("company_id");

CREATE TABLE "hr_planning_periods" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "starts_on" TIMESTAMP(3) NOT NULL,
    "ends_on" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'brouillon',
    CONSTRAINT "hr_planning_periods_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_planning_periods_company_id_id_key" ON "hr_planning_periods"("company_id", "id");

CREATE TABLE "hr_planning_versions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'brouillon',
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_planning_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_planning_versions_company_id_id_key" ON "hr_planning_versions"("company_id", "id");
CREATE INDEX "hr_planning_versions_company_id_period_id_idx" ON "hr_planning_versions"("company_id", "period_id");
ALTER TABLE "hr_planning_versions" ADD CONSTRAINT "hr_planning_versions_period_fkey" FOREIGN KEY ("company_id", "period_id") REFERENCES "hr_planning_periods"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "hr_planning_publications" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "target_id" TEXT,
    "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified" BOOLEAN NOT NULL DEFAULT false,
    "real_send" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "hr_planning_publications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_planning_publications_company_id_id_key" ON "hr_planning_publications"("company_id", "id");
ALTER TABLE "hr_planning_publications" ADD CONSTRAINT "hr_planning_publications_version_fkey" FOREIGN KEY ("company_id", "version_id") REFERENCES "hr_planning_versions"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_planning_publications" ADD CONSTRAINT "hr_planning_publications_real_send_check" CHECK ("real_send" = false);

CREATE TABLE "hr_planning_acks" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "publication_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "consulted_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    CONSTRAINT "hr_planning_acks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_planning_acks_company_id_publication_id_agent_id_key" ON "hr_planning_acks"("company_id", "publication_id", "agent_id");

CREATE TABLE "hr_agent_occupancies" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "vacation_id" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    CONSTRAINT "hr_agent_occupancies_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_agent_occupancies_company_id_vacation_id_agent_id_key" ON "hr_agent_occupancies"("company_id", "vacation_id", "agent_id");
CREATE INDEX "hr_agent_occupancies_company_id_agent_id_idx" ON "hr_agent_occupancies"("company_id", "agent_id");
ALTER TABLE "hr_agent_occupancies" ADD CONSTRAINT "hr_agent_occupancies_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_agent_occupancies" ADD CONSTRAINT "hr_agent_occupancies_vacation_fkey" FOREIGN KEY ("company_id", "vacation_id") REFERENCES "vacations"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "hr_agent_occupancies" ADD CONSTRAINT "hr_agent_occupancies_no_overlap" EXCLUDE USING gist (
  "company_id" WITH =,
  "agent_id" WITH =,
  tsrange("starts_at", "ends_at", '[)') WITH &&
) WHERE ("status" = 'active');

CREATE TABLE "hr_recurrence_templates" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "weekdays" JSONB NOT NULL DEFAULT '[]',
    "cycle" TEXT NOT NULL DEFAULT 'semaine',
    CONSTRAINT "hr_recurrence_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_recurrence_templates_company_id_id_key" ON "hr_recurrence_templates"("company_id", "id");

CREATE TABLE "hr_replacement_requests" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "vacation_id" TEXT NOT NULL,
    "absent_agent_id" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'demandee',
    "proposed_agent_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_replacement_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_replacement_requests_company_id_id_key" ON "hr_replacement_requests"("company_id", "id");

CREATE TABLE "hr_timesheets" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'brouillon',
    "planned_minutes" INTEGER NOT NULL DEFAULT 0,
    "actual_minutes" INTEGER NOT NULL DEFAULT 0,
    "validated_minutes" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_timesheets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_timesheets_company_id_id_key" ON "hr_timesheets"("company_id", "id");
CREATE INDEX "hr_timesheets_company_id_agent_id_idx" ON "hr_timesheets"("company_id", "agent_id");

CREATE TABLE "hr_timesheet_corrections" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "timesheet_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "actor_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_timesheet_corrections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "hr_timesheet_corrections_company_id_timesheet_id_idx" ON "hr_timesheet_corrections"("company_id", "timesheet_id");

CREATE TABLE "hr_payroll_periods" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "starts_on" TIMESTAMP(3) NOT NULL,
    "ends_on" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ouverte',
    "closed_at" TIMESTAMP(3),
    "payslip_claim" BOOLEAN NOT NULL DEFAULT false,
    "dsn_sent" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "hr_payroll_periods_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_payroll_periods_company_id_id_key" ON "hr_payroll_periods"("company_id", "id");
ALTER TABLE "hr_payroll_periods" ADD CONSTRAINT "hr_payroll_periods_payslip_check" CHECK ("payslip_claim" = false);
ALTER TABLE "hr_payroll_periods" ADD CONSTRAINT "hr_payroll_periods_dsn_check" CHECK ("dsn_sent" = false);

CREATE TABLE "hr_payroll_variables" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "rate_cents" INTEGER,
    "rule_version_id" TEXT,
    "source" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'previsionnel',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_payroll_variables_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_payroll_variables_company_id_id_key" ON "hr_payroll_variables"("company_id", "id");
CREATE INDEX "hr_payroll_variables_company_id_period_id_agent_id_idx" ON "hr_payroll_variables"("company_id", "period_id", "agent_id");
ALTER TABLE "hr_payroll_variables" ADD CONSTRAINT "hr_payroll_variables_period_fkey" FOREIGN KEY ("company_id", "period_id") REFERENCES "hr_payroll_periods"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "hr_payroll_exports" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "real_send" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_payroll_exports_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_payroll_exports_company_id_id_key" ON "hr_payroll_exports"("company_id", "id");
ALTER TABLE "hr_payroll_exports" ADD CONSTRAINT "hr_payroll_exports_real_send_check" CHECK ("real_send" = false);

CREATE TABLE "hr_cost_rates" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT,
    "hourly_cost_cents" INTEGER NOT NULL,
    "charges_rate" DECIMAL(8,4) NOT NULL,
    "estimated" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "hr_cost_rates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hr_cost_rates_company_id_id_key" ON "hr_cost_rates"("company_id", "id");

CREATE TABLE "hr_sensitive_accesses" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_sensitive_accesses_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "hr_sensitive_accesses_company_id_created_at_idx" ON "hr_sensitive_accesses"("company_id", "created_at");

ALTER TABLE "hr_labor_rule_versions" ADD CONSTRAINT "hr_labor_rule_versions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_work_time_policies" ADD CONSTRAINT "hr_work_time_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_planning_periods" ADD CONSTRAINT "hr_planning_periods_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_professional_cards" ADD CONSTRAINT "hr_professional_cards_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_training_records" ADD CONSTRAINT "hr_training_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_leave_requests" ADD CONSTRAINT "hr_leave_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_absence_records" ADD CONSTRAINT "hr_absence_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_agent_availabilities" ADD CONSTRAINT "hr_agent_availabilities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_planning_acks" ADD CONSTRAINT "hr_planning_acks_publication_fkey" FOREIGN KEY ("company_id", "publication_id") REFERENCES "hr_planning_publications"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_planning_acks" ADD CONSTRAINT "hr_planning_acks_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_recurrence_templates" ADD CONSTRAINT "hr_recurrence_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_replacement_requests" ADD CONSTRAINT "hr_replacement_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_timesheets" ADD CONSTRAINT "hr_timesheets_agent_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_payroll_periods" ADD CONSTRAINT "hr_payroll_periods_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_cost_rates" ADD CONSTRAINT "hr_cost_rates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_sensitive_accesses" ADD CONSTRAINT "hr_sensitive_accesses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
