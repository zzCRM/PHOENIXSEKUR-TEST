-- Lot 6 : supervision opérationnelle, worker durable, alertes et notifications.
-- Aucune donnée historique n'est supprimée.

ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'planifiee';
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Europe/Paris';
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3);
ALTER TABLE "vacations" ADD COLUMN IF NOT EXISTS "replacement_of_id" TEXT;

CREATE TABLE IF NOT EXISTS "supervision_policies" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "scope_key" TEXT NOT NULL,
  "agency_id" TEXT,
  "site_id" TEXT,
  "post_id" TEXT,
  "alert_type" TEXT NOT NULL,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updated_by" TEXT NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "supervision_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "alert_rules" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "policy_id" TEXT,
  "alert_type" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "payload" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "alert_rules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "operational_alerts" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "anomaly_key" TEXT NOT NULL,
  "generation" INTEGER NOT NULL DEFAULT 1,
  "alert_type" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'attention',
  "status" TEXT NOT NULL DEFAULT 'ouverte',
  "agency_id" TEXT,
  "client_id" TEXT,
  "site_id" TEXT,
  "post_id" TEXT,
  "agent_id" TEXT,
  "vacation_id" TEXT,
  "session_id" TEXT,
  "run_id" TEXT,
  "title" TEXT NOT NULL,
  "details" JSONB NOT NULL DEFAULT '{}',
  "client_visible" BOOLEAN NOT NULL DEFAULT false,
  "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notified_at" TIMESTAMP(3),
  "acknowledged_at" TIMESTAMP(3),
  "resolved_at" TIMESTAMP(3),
  "closed_at" TIMESTAMP(3),
  "cancelled_at" TIMESTAMP(3),
  "cancel_reason" TEXT,
  "last_detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "operational_alerts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "alert_events" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "actor_id" TEXT,
  "kind" TEXT NOT NULL,
  "from_status" TEXT,
  "to_status" TEXT,
  "comment" TEXT,
  "measures" TEXT,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "alert_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "alert_assignments" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "assignee_id" TEXT NOT NULL,
  "assigned_by" TEXT NOT NULL,
  "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "released_at" TIMESTAMP(3),
  CONSTRAINT "alert_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "alert_acknowledgements" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "acknowledged_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "comment" TEXT,
  CONSTRAINT "alert_acknowledgements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "alert_escalations" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT NOT NULL,
  "from_level" INTEGER NOT NULL,
  "to_level" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "recipient_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "alert_escalations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "notification_deliveries" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "alert_id" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'en_attente',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_error" TEXT,
  "provider_ref" TEXT,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "accepted_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "consulted_at" TIMESTAMP(3),
  CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "on_call_schedules" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "agency_id" TEXT,
  "site_id" TEXT,
  "role" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "backup_user_id" TEXT,
  "starts_at" TIMESTAMP(3) NOT NULL,
  "ends_at" TIMESTAMP(3) NOT NULL,
  "available" BOOLEAN NOT NULL DEFAULT true,
  "replaced_by_id" TEXT,
  CONSTRAINT "on_call_schedules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "worker_jobs" (
  "id" TEXT NOT NULL,
  "company_id" TEXT,
  "kind" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "payload" JSONB NOT NULL DEFAULT '{}',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 8,
  "next_run_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_by" TEXT,
  "locked_until" TIMESTAMP(3),
  "last_error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "worker_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "worker_executions" (
  "id" TEXT NOT NULL,
  "job_id" TEXT NOT NULL,
  "worker_id" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMP(3),
  "error" TEXT,
  "result" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "worker_executions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "worker_heartbeats" (
  "id" TEXT NOT NULL,
  "worker_id" TEXT NOT NULL,
  "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_success_at" TIMESTAMP(3),
  "last_failure_at" TIMESTAMP(3),
  "last_error" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ok',
  CONSTRAINT "worker_heartbeats_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "device_heartbeats" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "device_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "session_id" TEXT,
  "app_version" TEXT,
  "permissions" JSONB NOT NULL DEFAULT '{}',
  "gps_tracking" TEXT,
  "battery_level" DOUBLE PRECISION,
  "sync_state" TEXT,
  "pending_events" INTEGER NOT NULL DEFAULT 0,
  "last_communication_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "cause" TEXT NOT NULL DEFAULT 'etat_inconnu',
  CONSTRAINT "device_heartbeats_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "operational_snapshots" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payload" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "operational_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "random_round_plans" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "template_id" TEXT NOT NULL,
  "site_id" TEXT NOT NULL,
  "window_start" TIMESTAMP(3) NOT NULL,
  "window_end" TIMESTAMP(3) NOT NULL,
  "frequency" INTEGER NOT NULL DEFAULT 1,
  "generated_at" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'planifie',
  "payload" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "random_round_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "supervision_report_schedules" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "frequency" TEXT NOT NULL DEFAULT 'daily',
  "recipients" JSONB NOT NULL DEFAULT '[]',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "last_run_at" TIMESTAMP(3),
  CONSTRAINT "supervision_report_schedules_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "supervision_policies_company_id_scope_key_key" ON "supervision_policies"("company_id", "scope_key");
CREATE INDEX IF NOT EXISTS "supervision_policies_company_id_alert_type_idx" ON "supervision_policies"("company_id", "alert_type");
CREATE UNIQUE INDEX IF NOT EXISTS "alert_rules_company_id_alert_type_policy_id_key" ON "alert_rules"("company_id", "alert_type", "policy_id");
CREATE INDEX IF NOT EXISTS "alert_rules_company_id_idx" ON "alert_rules"("company_id");
CREATE UNIQUE INDEX IF NOT EXISTS "operational_alerts_company_id_anomaly_key_generation_key" ON "operational_alerts"("company_id", "anomaly_key", "generation");
CREATE UNIQUE INDEX IF NOT EXISTS "operational_alerts_active_anomaly_key" ON "operational_alerts"("company_id", "anomaly_key") WHERE "status" NOT IN ('resolue', 'cloturee', 'annulee');
CREATE INDEX IF NOT EXISTS "operational_alerts_company_id_status_severity_idx" ON "operational_alerts"("company_id", "status", "severity");
CREATE INDEX IF NOT EXISTS "operational_alerts_company_id_site_id_opened_at_idx" ON "operational_alerts"("company_id", "site_id", "opened_at");
CREATE INDEX IF NOT EXISTS "alert_events_company_id_alert_id_created_at_idx" ON "alert_events"("company_id", "alert_id", "created_at");
CREATE INDEX IF NOT EXISTS "alert_assignments_company_id_alert_id_idx" ON "alert_assignments"("company_id", "alert_id");
CREATE INDEX IF NOT EXISTS "alert_acknowledgements_company_id_alert_id_idx" ON "alert_acknowledgements"("company_id", "alert_id");
CREATE INDEX IF NOT EXISTS "alert_escalations_company_id_alert_id_idx" ON "alert_escalations"("company_id", "alert_id");
CREATE UNIQUE INDEX IF NOT EXISTS "notification_deliveries_company_id_idempotency_key_key" ON "notification_deliveries"("company_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "notification_deliveries_company_id_status_next_attempt_at_idx" ON "notification_deliveries"("company_id", "status", "next_attempt_at");
CREATE INDEX IF NOT EXISTS "on_call_schedules_company_id_site_id_starts_at_idx" ON "on_call_schedules"("company_id", "site_id", "starts_at");
CREATE UNIQUE INDEX IF NOT EXISTS "worker_jobs_kind_idempotency_key_key" ON "worker_jobs"("kind", "idempotency_key");
CREATE INDEX IF NOT EXISTS "worker_jobs_status_next_run_at_idx" ON "worker_jobs"("status", "next_run_at");
CREATE INDEX IF NOT EXISTS "worker_executions_job_id_started_at_idx" ON "worker_executions"("job_id", "started_at");
CREATE UNIQUE INDEX IF NOT EXISTS "worker_heartbeats_worker_id_key" ON "worker_heartbeats"("worker_id");
CREATE UNIQUE INDEX IF NOT EXISTS "device_heartbeats_company_id_device_id_key" ON "device_heartbeats"("company_id", "device_id");
CREATE INDEX IF NOT EXISTS "device_heartbeats_company_id_last_communication_at_idx" ON "device_heartbeats"("company_id", "last_communication_at");
CREATE INDEX IF NOT EXISTS "operational_snapshots_company_id_captured_at_idx" ON "operational_snapshots"("company_id", "captured_at");
CREATE INDEX IF NOT EXISTS "random_round_plans_company_id_site_id_window_start_idx" ON "random_round_plans"("company_id", "site_id", "window_start");
CREATE UNIQUE INDEX IF NOT EXISTS "supervision_report_schedules_company_id_kind_key" ON "supervision_report_schedules"("company_id", "kind");
CREATE INDEX IF NOT EXISTS "service_gps_points_company_id_received_at_idx" ON "service_gps_points"("company_id", "received_at");
CREATE INDEX IF NOT EXISTS "service_sessions_company_id_status_idx" ON "service_sessions"("company_id", "status");
CREATE INDEX IF NOT EXISTS "vacations_company_id_starts_at_idx" ON "vacations"("company_id", "starts_at");

ALTER TABLE "supervision_policies" DROP CONSTRAINT IF EXISTS "supervision_policies_company_id_fkey";
ALTER TABLE "supervision_policies" ADD CONSTRAINT "supervision_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alert_rules" DROP CONSTRAINT IF EXISTS "alert_rules_company_id_fkey";
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "operational_alerts" DROP CONSTRAINT IF EXISTS "operational_alerts_company_id_fkey";
ALTER TABLE "operational_alerts" ADD CONSTRAINT "operational_alerts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alert_events" DROP CONSTRAINT IF EXISTS "alert_events_company_id_fkey";
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alert_events" DROP CONSTRAINT IF EXISTS "alert_events_alert_id_fkey";
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "operational_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alert_assignments" DROP CONSTRAINT IF EXISTS "alert_assignments_alert_id_fkey";
ALTER TABLE "alert_assignments" ADD CONSTRAINT "alert_assignments_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "operational_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alert_acknowledgements" DROP CONSTRAINT IF EXISTS "alert_acknowledgements_alert_id_fkey";
ALTER TABLE "alert_acknowledgements" ADD CONSTRAINT "alert_acknowledgements_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "operational_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alert_escalations" DROP CONSTRAINT IF EXISTS "alert_escalations_alert_id_fkey";
ALTER TABLE "alert_escalations" ADD CONSTRAINT "alert_escalations_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "operational_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_deliveries" DROP CONSTRAINT IF EXISTS "notification_deliveries_company_id_fkey";
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "on_call_schedules" DROP CONSTRAINT IF EXISTS "on_call_schedules_company_id_fkey";
ALTER TABLE "on_call_schedules" ADD CONSTRAINT "on_call_schedules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "worker_executions" DROP CONSTRAINT IF EXISTS "worker_executions_job_id_fkey";
ALTER TABLE "worker_executions" ADD CONSTRAINT "worker_executions_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "worker_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "device_heartbeats" DROP CONSTRAINT IF EXISTS "device_heartbeats_company_id_fkey";
ALTER TABLE "device_heartbeats" ADD CONSTRAINT "device_heartbeats_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "operational_snapshots" DROP CONSTRAINT IF EXISTS "operational_snapshots_company_id_fkey";
ALTER TABLE "operational_snapshots" ADD CONSTRAINT "operational_snapshots_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "random_round_plans" DROP CONSTRAINT IF EXISTS "random_round_plans_company_id_fkey";
ALTER TABLE "random_round_plans" ADD CONSTRAINT "random_round_plans_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supervision_report_schedules" DROP CONSTRAINT IF EXISTS "supervision_report_schedules_company_id_fkey";
ALTER TABLE "supervision_report_schedules" ADD CONSTRAINT "supervision_report_schedules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
