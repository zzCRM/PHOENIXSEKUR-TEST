-- Lot 2 : moteur de prise de service.
-- Les clés SQL du lot 1 sont conservées. Ne pas utiliser prisma db push.

ALTER TABLE "agent_qualifications" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMP(3);

ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "site_id" TEXT;
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "post_id" TEXT;
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "agency_id" TEXT;
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "mission_id" TEXT;
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "actor_user_id" TEXT;
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "policy_snapshot" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "policy_version" TEXT;
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "refusal_reason" TEXT;

CREATE TABLE "clocking_idempotency" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "session_id" TEXT,
    "response" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "clocking_idempotency_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "clocking_idempotency_company_id_actor_id_operation_idempotency_key_key"
  ON "clocking_idempotency"("company_id", "actor_id", "operation", "idempotency_key");

ALTER TABLE "service_sessions" DROP CONSTRAINT IF EXISTS "service_sessions_status_check";
ALTER TABLE "service_sessions"
  ADD CONSTRAINT "service_sessions_status_check"
  CHECK ("status" IN ('pending', 'refused', 'derogation_pending', 'open', 'paused', 'closed'));

DROP INDEX IF EXISTS "service_sessions_one_open_per_agent";
CREATE UNIQUE INDEX "service_sessions_one_active_per_agent"
  ON "service_sessions" ("company_id", "agent_id")
  WHERE "status" IN ('pending', 'derogation_pending', 'open', 'paused');

ALTER TABLE "service_sessions"
  ADD CONSTRAINT "service_sessions_company_id_site_id_fkey"
  FOREIGN KEY ("company_id", "site_id") REFERENCES "sites"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "service_sessions"
  ADD CONSTRAINT "service_sessions_company_id_post_id_fkey"
  FOREIGN KEY ("company_id", "post_id") REFERENCES "security_posts"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
