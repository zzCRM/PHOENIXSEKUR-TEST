-- Lot 7 : moteur PTI / DATI relationnel, file critique, sessions de protection.
-- Aucune donnée historique n'est supprimée. Aucune chaîne de secours réelle.

CREATE TABLE IF NOT EXISTS "pti_policies" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "scope_key" TEXT NOT NULL,
  "agency_id" TEXT,
  "site_id" TEXT,
  "post_id" TEXT,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updated_by" TEXT NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pti_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_protection_sessions" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "agent_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "work_session_id" TEXT,
  "site_id" TEXT,
  "post_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'activation_demandee',
  "degraded_reasons" JSONB NOT NULL DEFAULT '[]',
  "prerequisites" JSONB NOT NULL DEFAULT '{}',
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMP(3),
  "end_reason" TEXT,
  "test_mode" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "pti_protection_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_device_states" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "device_id" TEXT NOT NULL,
  "agent_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "protection_session_id" TEXT,
  "battery_level" DOUBLE PRECISION,
  "communication_state" TEXT NOT NULL DEFAULT 'inconnue',
  "permissions" JSONB NOT NULL DEFAULT '{}',
  "sensors" JSONB NOT NULL DEFAULT '{}',
  "last_communication_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_latitude" DOUBLE PRECISION,
  "last_longitude" DOUBLE PRECISION,
  "last_accuracy_m" DOUBLE PRECISION,
  "last_located_at" TIMESTAMP(3),
  "location_state" TEXT NOT NULL DEFAULT 'inconnue',
  "cause" TEXT NOT NULL DEFAULT 'etat_inconnu',
  CONSTRAINT "pti_device_states_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_alerts" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "client_event_id" TEXT NOT NULL,
  "agent_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "protection_session_id" TEXT,
  "work_session_id" TEXT,
  "site_id" TEXT,
  "post_id" TEXT,
  "alert_type" TEXT NOT NULL,
  "trigger_kind" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'critique',
  "status" TEXT NOT NULL DEFAULT 'recue_serveur',
  "local_status" TEXT,
  "test_mode" BOOLEAN NOT NULL DEFAULT false,
  "captured_at" TIMESTAMP(3) NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "queued_at" TIMESTAMP(3),
  "first_notify_at" TIMESTAMP(3),
  "acknowledged_at" TIMESTAMP(3),
  "taken_over_at" TIMESTAMP(3),
  "intervention_at" TIMESTAMP(3),
  "secured_at" TIMESTAMP(3),
  "closed_at" TIMESTAMP(3),
  "close_reason" TEXT,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "accuracy_m" DOUBLE PRECISION,
  "located_at" TIMESTAMP(3),
  "location_state" TEXT NOT NULL DEFAULT 'inconnue',
  "communication_state" TEXT NOT NULL DEFAULT 'inconnue',
  "battery_level" DOUBLE PRECISION,
  "details" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "pti_alerts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_alert_events" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "actor_id" TEXT,
  "kind" TEXT NOT NULL,
  "from_status" TEXT,
  "to_status" TEXT,
  "comment" TEXT,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pti_alert_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_pre_alerts" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "agent_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "protection_session_id" TEXT,
  "alert_type" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ouverte',
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deadline_at" TIMESTAMP(3) NOT NULL,
  "cancelled_at" TIMESTAMP(3),
  "cancel_reason" TEXT,
  "transmitted_at" TIMESTAMP(3),
  "alert_id" TEXT,
  "client_event_id" TEXT NOT NULL,
  "payload" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "pti_pre_alerts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_acknowledgements" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "acknowledged_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "comment" TEXT,
  CONSTRAINT "pti_acknowledgements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_escalations" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "from_level" INTEGER NOT NULL,
  "to_level" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "recipient_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pti_escalations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_interventions" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "assignee_id" TEXT,
  "assigned_by" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'affectee',
  "measures" TEXT,
  "contact_note" TEXT,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "secured_at" TIMESTAMP(3),
  CONSTRAINT "pti_interventions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_check_ins" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "protection_session_id" TEXT NOT NULL,
  "agent_id" TEXT NOT NULL,
  "due_at" TIMESTAMP(3) NOT NULL,
  "remind_at" TIMESTAMP(3),
  "responded_at" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'attendu',
  "alert_id" TEXT,
  CONSTRAINT "pti_check_ins_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_deliveries" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "notification_id" TEXT,
  "channel" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'demande',
  "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "accepted_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "read_at" TIMESTAMP(3),
  "last_error" TEXT,
  CONSTRAINT "pti_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_test_sessions" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "started_by" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ouverte',
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMP(3),
  "payload" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "pti_test_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_critical_jobs" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT,
  "kind" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "priority" INTEGER NOT NULL DEFAULT 100,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 12,
  "next_run_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_by" TEXT,
  "locked_until" TIMESTAMP(3),
  "last_error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "started_at" TIMESTAMP(3),
  "finished_at" TIMESTAMP(3),
  CONSTRAINT "pti_critical_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pti_latency_samples" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "receive_ms" INTEGER,
  "create_ms" INTEGER,
  "queue_ms" INTEGER,
  "first_notify_ms" INTEGER,
  "escalate_ms" INTEGER,
  "captured_at" TIMESTAMP(3) NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pti_latency_samples_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "pti_policies_company_id_scope_key_key" ON "pti_policies"("company_id", "scope_key");
CREATE INDEX IF NOT EXISTS "pti_policies_company_id_idx" ON "pti_policies"("company_id");
CREATE UNIQUE INDEX IF NOT EXISTS "pti_protection_sessions_company_id_id_key" ON "pti_protection_sessions"("company_id", "id");
CREATE INDEX IF NOT EXISTS "pti_protection_sessions_company_id_agent_id_status_idx" ON "pti_protection_sessions"("company_id", "agent_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "pti_protection_sessions_one_active_per_agent"
  ON "pti_protection_sessions"("company_id", "agent_id")
  WHERE "status" IN ('activation_demandee', 'protection_active', 'protection_degradee', 'protection_indisponible');
CREATE UNIQUE INDEX IF NOT EXISTS "pti_device_states_company_id_device_id_key" ON "pti_device_states"("company_id", "device_id");
CREATE INDEX IF NOT EXISTS "pti_device_states_company_id_last_communication_at_idx" ON "pti_device_states"("company_id", "last_communication_at");
CREATE UNIQUE INDEX IF NOT EXISTS "pti_alerts_company_id_id_key" ON "pti_alerts"("company_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "pti_alerts_company_id_client_event_id_key" ON "pti_alerts"("company_id", "client_event_id");
CREATE INDEX IF NOT EXISTS "pti_alerts_company_id_status_received_at_idx" ON "pti_alerts"("company_id", "status", "received_at");
CREATE INDEX IF NOT EXISTS "pti_alerts_company_id_agent_id_status_idx" ON "pti_alerts"("company_id", "agent_id", "status");
CREATE INDEX IF NOT EXISTS "pti_alert_events_company_id_alert_id_created_at_idx" ON "pti_alert_events"("company_id", "alert_id", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "pti_pre_alerts_company_id_client_event_id_key" ON "pti_pre_alerts"("company_id", "client_event_id");
CREATE INDEX IF NOT EXISTS "pti_pre_alerts_company_id_status_deadline_at_idx" ON "pti_pre_alerts"("company_id", "status", "deadline_at");
CREATE INDEX IF NOT EXISTS "pti_acknowledgements_company_id_alert_id_idx" ON "pti_acknowledgements"("company_id", "alert_id");
CREATE INDEX IF NOT EXISTS "pti_escalations_company_id_alert_id_idx" ON "pti_escalations"("company_id", "alert_id");
CREATE INDEX IF NOT EXISTS "pti_interventions_company_id_alert_id_idx" ON "pti_interventions"("company_id", "alert_id");
CREATE INDEX IF NOT EXISTS "pti_check_ins_company_id_status_due_at_idx" ON "pti_check_ins"("company_id", "status", "due_at");
CREATE INDEX IF NOT EXISTS "pti_deliveries_company_id_alert_id_idx" ON "pti_deliveries"("company_id", "alert_id");
CREATE INDEX IF NOT EXISTS "pti_test_sessions_company_id_status_idx" ON "pti_test_sessions"("company_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "pti_critical_jobs_company_id_idempotency_key_key" ON "pti_critical_jobs"("company_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "pti_critical_jobs_status_priority_next_run_at_idx" ON "pti_critical_jobs"("status", "priority", "next_run_at");
CREATE INDEX IF NOT EXISTS "pti_latency_samples_company_id_created_at_idx" ON "pti_latency_samples"("company_id", "created_at");

ALTER TABLE "pti_policies" DROP CONSTRAINT IF EXISTS "pti_policies_company_id_fkey";
ALTER TABLE "pti_policies" ADD CONSTRAINT "pti_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_protection_sessions" DROP CONSTRAINT IF EXISTS "pti_protection_sessions_company_id_fkey";
ALTER TABLE "pti_protection_sessions" ADD CONSTRAINT "pti_protection_sessions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_device_states" DROP CONSTRAINT IF EXISTS "pti_device_states_company_id_fkey";
ALTER TABLE "pti_device_states" ADD CONSTRAINT "pti_device_states_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alerts" DROP CONSTRAINT IF EXISTS "pti_alerts_company_id_fkey";
ALTER TABLE "pti_alerts" ADD CONSTRAINT "pti_alerts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alert_events" DROP CONSTRAINT IF EXISTS "pti_alert_events_company_id_fkey";
ALTER TABLE "pti_alert_events" ADD CONSTRAINT "pti_alert_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alert_events" DROP CONSTRAINT IF EXISTS "pti_alert_events_alert_id_fkey";
ALTER TABLE "pti_alert_events" ADD CONSTRAINT "pti_alert_events_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "pti_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_pre_alerts" DROP CONSTRAINT IF EXISTS "pti_pre_alerts_company_id_fkey";
ALTER TABLE "pti_pre_alerts" ADD CONSTRAINT "pti_pre_alerts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_acknowledgements" DROP CONSTRAINT IF EXISTS "pti_acknowledgements_company_id_fkey";
ALTER TABLE "pti_acknowledgements" ADD CONSTRAINT "pti_acknowledgements_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_acknowledgements" DROP CONSTRAINT IF EXISTS "pti_acknowledgements_alert_id_fkey";
ALTER TABLE "pti_acknowledgements" ADD CONSTRAINT "pti_acknowledgements_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "pti_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_escalations" DROP CONSTRAINT IF EXISTS "pti_escalations_company_id_fkey";
ALTER TABLE "pti_escalations" ADD CONSTRAINT "pti_escalations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_escalations" DROP CONSTRAINT IF EXISTS "pti_escalations_alert_id_fkey";
ALTER TABLE "pti_escalations" ADD CONSTRAINT "pti_escalations_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "pti_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_interventions" DROP CONSTRAINT IF EXISTS "pti_interventions_company_id_fkey";
ALTER TABLE "pti_interventions" ADD CONSTRAINT "pti_interventions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_interventions" DROP CONSTRAINT IF EXISTS "pti_interventions_alert_id_fkey";
ALTER TABLE "pti_interventions" ADD CONSTRAINT "pti_interventions_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "pti_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_check_ins" DROP CONSTRAINT IF EXISTS "pti_check_ins_company_id_fkey";
ALTER TABLE "pti_check_ins" ADD CONSTRAINT "pti_check_ins_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_deliveries" DROP CONSTRAINT IF EXISTS "pti_deliveries_company_id_fkey";
ALTER TABLE "pti_deliveries" ADD CONSTRAINT "pti_deliveries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_deliveries" DROP CONSTRAINT IF EXISTS "pti_deliveries_alert_id_fkey";
ALTER TABLE "pti_deliveries" ADD CONSTRAINT "pti_deliveries_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "pti_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_test_sessions" DROP CONSTRAINT IF EXISTS "pti_test_sessions_company_id_fkey";
ALTER TABLE "pti_test_sessions" ADD CONSTRAINT "pti_test_sessions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_critical_jobs" DROP CONSTRAINT IF EXISTS "pti_critical_jobs_company_id_fkey";
ALTER TABLE "pti_critical_jobs" ADD CONSTRAINT "pti_critical_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_latency_samples" DROP CONSTRAINT IF EXISTS "pti_latency_samples_company_id_fkey";
ALTER TABLE "pti_latency_samples" ADD CONSTRAINT "pti_latency_samples_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_latency_samples" DROP CONSTRAINT IF EXISTS "pti_latency_samples_alert_id_fkey";
ALTER TABLE "pti_latency_samples" ADD CONSTRAINT "pti_latency_samples_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "pti_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pti_protection_sessions" DROP CONSTRAINT IF EXISTS "pti_protection_sessions_company_id_agent_id_fkey";
ALTER TABLE "pti_protection_sessions" ADD CONSTRAINT "pti_protection_sessions_company_id_agent_id_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_device_states" DROP CONSTRAINT IF EXISTS "pti_device_states_company_id_agent_id_fkey";
ALTER TABLE "pti_device_states" ADD CONSTRAINT "pti_device_states_company_id_agent_id_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alerts" DROP CONSTRAINT IF EXISTS "pti_alerts_company_id_agent_id_fkey";
ALTER TABLE "pti_alerts" ADD CONSTRAINT "pti_alerts_company_id_agent_id_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alerts" DROP CONSTRAINT IF EXISTS "pti_alerts_company_id_site_id_fkey";
ALTER TABLE "pti_alerts" ADD CONSTRAINT "pti_alerts_company_id_site_id_fkey" FOREIGN KEY ("company_id", "site_id") REFERENCES "sites"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alerts" DROP CONSTRAINT IF EXISTS "pti_alerts_company_id_post_id_fkey";
ALTER TABLE "pti_alerts" ADD CONSTRAINT "pti_alerts_company_id_post_id_fkey" FOREIGN KEY ("company_id", "post_id") REFERENCES "security_posts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alerts" DROP CONSTRAINT IF EXISTS "pti_alerts_company_id_work_session_id_fkey";
ALTER TABLE "pti_alerts" ADD CONSTRAINT "pti_alerts_company_id_work_session_id_fkey" FOREIGN KEY ("company_id", "work_session_id") REFERENCES "service_sessions"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_alert_events" DROP CONSTRAINT IF EXISTS "pti_alert_events_company_id_alert_id_fkey";
ALTER TABLE "pti_alert_events" ADD CONSTRAINT "pti_alert_events_company_id_alert_id_fkey" FOREIGN KEY ("company_id", "alert_id") REFERENCES "pti_alerts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_pre_alerts" DROP CONSTRAINT IF EXISTS "pti_pre_alerts_company_id_agent_id_fkey";
ALTER TABLE "pti_pre_alerts" ADD CONSTRAINT "pti_pre_alerts_company_id_agent_id_fkey" FOREIGN KEY ("company_id", "agent_id") REFERENCES "agents"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_acknowledgements" DROP CONSTRAINT IF EXISTS "pti_acknowledgements_company_id_alert_id_fkey";
ALTER TABLE "pti_acknowledgements" ADD CONSTRAINT "pti_acknowledgements_company_id_alert_id_fkey" FOREIGN KEY ("company_id", "alert_id") REFERENCES "pti_alerts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_escalations" DROP CONSTRAINT IF EXISTS "pti_escalations_company_id_alert_id_fkey";
ALTER TABLE "pti_escalations" ADD CONSTRAINT "pti_escalations_company_id_alert_id_fkey" FOREIGN KEY ("company_id", "alert_id") REFERENCES "pti_alerts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_interventions" DROP CONSTRAINT IF EXISTS "pti_interventions_company_id_alert_id_fkey";
ALTER TABLE "pti_interventions" ADD CONSTRAINT "pti_interventions_company_id_alert_id_fkey" FOREIGN KEY ("company_id", "alert_id") REFERENCES "pti_alerts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_check_ins" DROP CONSTRAINT IF EXISTS "pti_check_ins_company_id_protection_session_id_fkey";
ALTER TABLE "pti_check_ins" ADD CONSTRAINT "pti_check_ins_company_id_protection_session_id_fkey" FOREIGN KEY ("company_id", "protection_session_id") REFERENCES "pti_protection_sessions"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_deliveries" DROP CONSTRAINT IF EXISTS "pti_deliveries_company_id_alert_id_fkey";
ALTER TABLE "pti_deliveries" ADD CONSTRAINT "pti_deliveries_company_id_alert_id_fkey" FOREIGN KEY ("company_id", "alert_id") REFERENCES "pti_alerts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pti_latency_samples" DROP CONSTRAINT IF EXISTS "pti_latency_samples_company_id_alert_id_fkey";
ALTER TABLE "pti_latency_samples" ADD CONSTRAINT "pti_latency_samples_company_id_alert_id_fkey" FOREIGN KEY ("company_id", "alert_id") REFERENCES "pti_alerts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
