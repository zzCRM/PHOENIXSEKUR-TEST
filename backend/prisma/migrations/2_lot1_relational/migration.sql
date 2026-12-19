-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agencies" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "agencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_contracts" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "agency_id" TEXT,
    "title" TEXT,
    "status" TEXT NOT NULL DEFAULT 'actif',

    CONSTRAINT "service_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_posts" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "security_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qualifications" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "qualifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_qualifications" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "qualification_id" TEXT NOT NULL,

    CONSTRAINT "agent_qualifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vacations" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "mission_id" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "required_headcount" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "vacations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vacation_assignments" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "vacation_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,

    CONSTRAINT "vacation_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_policies" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "site_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_policies" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "post_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_sessions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "vacation_id" TEXT,
    "status" TEXT NOT NULL,
    "captured_at" TIMESTAMP(3),
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),

    CONSTRAINT "service_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_pauses" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "service_pauses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_proofs" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payload" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "service_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_corrections" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "session_id" TEXT,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_email" TEXT,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "reason" TEXT,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historical_issues" (
    "id" TEXT NOT NULL,
    "company_id" TEXT,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'quarantine',
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historical_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agencies_company_id_idx" ON "agencies"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "agencies_company_id_id_key" ON "agencies"("company_id", "id");

-- CreateIndex
CREATE INDEX "service_contracts_company_id_idx" ON "service_contracts"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_contracts_company_id_id_key" ON "service_contracts"("company_id", "id");

-- CreateIndex
CREATE INDEX "security_posts_company_id_site_id_idx" ON "security_posts"("company_id", "site_id");

-- CreateIndex
CREATE UNIQUE INDEX "security_posts_company_id_id_key" ON "security_posts"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "security_posts_company_id_id_site_id_key" ON "security_posts"("company_id", "id", "site_id");

-- CreateIndex
CREATE UNIQUE INDEX "qualifications_company_id_code_key" ON "qualifications"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "qualifications_company_id_id_key" ON "qualifications"("company_id", "id");

-- CreateIndex
CREATE INDEX "agent_qualifications_company_id_idx" ON "agent_qualifications"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_qualifications_company_id_agent_id_qualification_id_key" ON "agent_qualifications"("company_id", "agent_id", "qualification_id");

-- CreateIndex
CREATE INDEX "vacations_company_id_site_id_idx" ON "vacations"("company_id", "site_id");

-- CreateIndex
CREATE UNIQUE INDEX "vacations_company_id_id_key" ON "vacations"("company_id", "id");

-- CreateIndex
CREATE INDEX "vacation_assignments_company_id_agent_id_idx" ON "vacation_assignments"("company_id", "agent_id");

-- CreateIndex
CREATE UNIQUE INDEX "vacation_assignments_company_id_vacation_id_agent_id_key" ON "vacation_assignments"("company_id", "vacation_id", "agent_id");

-- CreateIndex
CREATE UNIQUE INDEX "site_policies_company_id_site_id_key" ON "site_policies"("company_id", "site_id");

-- CreateIndex
CREATE UNIQUE INDEX "post_policies_company_id_post_id_key" ON "post_policies"("company_id", "post_id");

-- CreateIndex
CREATE INDEX "service_sessions_company_id_agent_id_idx" ON "service_sessions"("company_id", "agent_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_sessions_company_id_id_key" ON "service_sessions"("company_id", "id");

-- CreateIndex
CREATE INDEX "service_pauses_company_id_session_id_idx" ON "service_pauses"("company_id", "session_id");

-- CreateIndex
CREATE INDEX "service_proofs_company_id_session_id_idx" ON "service_proofs"("company_id", "session_id");

-- CreateIndex
CREATE INDEX "service_corrections_company_id_target_type_target_id_idx" ON "service_corrections"("company_id", "target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_events_company_id_created_at_idx" ON "audit_events"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "historical_issues_status_idx" ON "historical_issues"("status");

-- CreateIndex
CREATE UNIQUE INDEX "historical_issues_entity_entity_id_reason_key" ON "historical_issues"("entity", "entity_id", "reason");

-- CreateIndex
CREATE UNIQUE INDEX "agents_company_id_id_key" ON "agents"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "clients_company_id_id_key" ON "clients"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "missions_company_id_id_key" ON "missions"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sites_company_id_id_key" ON "sites"("company_id", "id");

-- AddForeignKey
ALTER TABLE "agencies" ADD CONSTRAINT "agencies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_posts" ADD CONSTRAINT "security_posts_company_id_site_id_fkey" FOREIGN KEY ("company_id", "site_id") REFERENCES "sites"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vacations" ADD CONSTRAINT "vacations_company_id_post_id_fkey" FOREIGN KEY ("company_id", "post_id") REFERENCES "security_posts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vacation_assignments" ADD CONSTRAINT "vacation_assignments_company_id_vacation_id_fkey" FOREIGN KEY ("company_id", "vacation_id") REFERENCES "vacations"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_policies" ADD CONSTRAINT "post_policies_company_id_post_id_fkey" FOREIGN KEY ("company_id", "post_id") REFERENCES "security_posts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_pauses" ADD CONSTRAINT "service_pauses_company_id_session_id_fkey" FOREIGN KEY ("company_id", "session_id") REFERENCES "service_sessions"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_proofs" ADD CONSTRAINT "service_proofs_company_id_session_id_fkey" FOREIGN KEY ("company_id", "session_id") REFERENCES "service_sessions"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_corrections" ADD CONSTRAINT "service_corrections_company_id_session_id_fkey" FOREIGN KEY ("company_id", "session_id") REFERENCES "service_sessions"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Lot 1 : contraintes supplémentaires, y compris interentreprises et concurrence.

ALTER TABLE "service_contracts"
  ADD CONSTRAINT "service_contracts_company_id_client_id_fkey"
  FOREIGN KEY ("company_id", "client_id") REFERENCES "clients"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_qualifications"
  ADD CONSTRAINT "agent_qualifications_company_id_agent_id_fkey"
  FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_qualifications"
  ADD CONSTRAINT "agent_qualifications_company_id_qualification_id_fkey"
  FOREIGN KEY ("company_id", "qualification_id") REFERENCES "qualifications"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vacations"
  ADD CONSTRAINT "vacations_company_id_site_id_fkey"
  FOREIGN KEY ("company_id", "site_id") REFERENCES "sites"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vacation_assignments"
  ADD CONSTRAINT "vacation_assignments_company_id_agent_id_fkey"
  FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "site_policies"
  ADD CONSTRAINT "site_policies_company_id_site_id_fkey"
  FOREIGN KEY ("company_id", "site_id") REFERENCES "sites"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "service_sessions"
  ADD CONSTRAINT "service_sessions_company_id_agent_id_fkey"
  FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "service_contracts"
  ADD CONSTRAINT "service_contracts_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "service_contracts"
  ADD CONSTRAINT "service_contracts_company_id_agency_id_fkey"
  FOREIGN KEY ("company_id", "agency_id") REFERENCES "agencies"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "qualifications"
  ADD CONSTRAINT "qualifications_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vacations"
  ADD CONSTRAINT "vacations_company_id_post_id_site_id_fkey"
  FOREIGN KEY ("company_id", "post_id", "site_id") REFERENCES "security_posts"("company_id", "id", "site_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vacations"
  ADD CONSTRAINT "vacations_period_check"
  CHECK ("ends_at" > "starts_at");

ALTER TABLE "vacations"
  ADD CONSTRAINT "vacations_headcount_check"
  CHECK ("required_headcount" >= 1);

ALTER TABLE "service_sessions"
  ADD CONSTRAINT "service_sessions_company_id_vacation_id_fkey"
  FOREIGN KEY ("company_id", "vacation_id") REFERENCES "vacations"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "service_sessions"
  ADD CONSTRAINT "service_sessions_status_check"
  CHECK ("status" IN ('open', 'closed', 'pending', 'refused'));

CREATE UNIQUE INDEX "service_sessions_one_open_per_agent"
  ON "service_sessions" ("company_id", "agent_id")
  WHERE "status" = 'open';

CREATE UNIQUE INDEX "service_pauses_one_open_per_session"
  ON "service_pauses" ("company_id", "session_id")
  WHERE "ended_at" IS NULL;

CREATE OR REPLACE FUNCTION prevent_audit_event_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Les événements d''audit ne peuvent pas être modifiés ni supprimés';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_events_no_update
  BEFORE UPDATE OR DELETE ON "audit_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation();
