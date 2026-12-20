-- Lot 3 : preuves de présence. Ne pas utiliser prisma db push.
-- Les clés SQL des lots 1 et 2 sont conservées.

ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "pending_expires_at" TIMESTAMP(3);
ALTER TABLE "service_sessions" ADD COLUMN IF NOT EXISTS "planned_end_at" TIMESTAMP(3);

ALTER TABLE "service_proofs" ADD COLUMN IF NOT EXISTS "sha256" TEXT;
ALTER TABLE "service_proofs" ADD COLUMN IF NOT EXISTS "challenge_id" TEXT;
CREATE INDEX IF NOT EXISTS "service_proofs_company_id_sha256_idx" ON "service_proofs"("company_id", "sha256");

CREATE TABLE IF NOT EXISTS "agent_user_links" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "linked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "linked_by" TEXT,
    CONSTRAINT "agent_user_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "agent_user_links_company_id_user_id_key" ON "agent_user_links"("company_id", "user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "agent_user_links_company_id_agent_id_key" ON "agent_user_links"("company_id", "agent_id");

CREATE TABLE IF NOT EXISTS "proof_challenges" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "post_id" TEXT,
    "vacation_id" TEXT,
    "operation" TEXT NOT NULL,
    "policy_version" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    CONSTRAINT "proof_challenges_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "proof_challenges_company_id_user_id_idx" ON "proof_challenges"("company_id", "user_id");

CREATE TABLE IF NOT EXISTS "site_qr_credentials" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "post_id" TEXT,
    "kind" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "expires_at" TIMESTAMP(3),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    CONSTRAINT "site_qr_credentials_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "site_qr_credentials_company_id_site_id_idx" ON "site_qr_credentials"("company_id", "site_id");

CREATE TABLE IF NOT EXISTS "site_qr_usages" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "credential_id" TEXT NOT NULL,
    "session_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_qr_usages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "site_qr_usages_company_id_credential_id_idx" ON "site_qr_usages"("company_id", "credential_id");

CREATE TABLE IF NOT EXISTS "site_geofences" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "center_lat" DOUBLE PRECISION,
    "center_lng" DOUBLE PRECISION,
    "radius_m" DOUBLE PRECISION,
    "polygon" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_geofences_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "site_geofences_company_id_site_id_key" ON "site_geofences"("company_id", "site_id");

CREATE TABLE IF NOT EXISTS "site_geofence_history" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changed_by" TEXT NOT NULL,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_geofence_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "site_geofence_history_company_id_site_id_idx" ON "site_geofence_history"("company_id", "site_id");

CREATE TABLE IF NOT EXISTS "service_gps_points" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "accuracy_m" DOUBLE PRECISION,
    "captured_at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL,
    "delayed" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "service_gps_points_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "service_gps_points_company_id_session_id_captured_at_idx"
  ON "service_gps_points"("company_id", "session_id", "captured_at");

ALTER TABLE "service_gps_points"
  ADD CONSTRAINT "service_gps_points_company_id_session_id_fkey"
  FOREIGN KEY ("company_id", "session_id") REFERENCES "service_sessions"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "service_extensions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "planned_end_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "service_extensions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "service_extensions_company_id_session_id_idx" ON "service_extensions"("company_id", "session_id");

ALTER TABLE "service_extensions"
  ADD CONSTRAINT "service_extensions_company_id_session_id_fkey"
  FOREIGN KEY ("company_id", "session_id") REFERENCES "service_sessions"("company_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "historical_regularizations" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "prise_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "historical_regularizations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "historical_regularizations_company_id_prise_id_key"
  ON "historical_regularizations"("company_id", "prise_id");

CREATE UNIQUE INDEX IF NOT EXISTS "agents_company_user_id_unique"
  ON "agents" ("company_id", ((data->>'user_id')))
  WHERE (data->>'user_id') IS NOT NULL AND (data->>'user_id') <> '';
