-- Lot 5 : sessions mobiles, appareils et notifications. Aucune donnée historique n'est supprimée.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "token_version" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "mobile_sessions" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "device_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "revoked_at" TIMESTAMP(3),
  "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mobile_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "mobile_devices" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "label" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMP(3),
  "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mobile_devices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "push_registrations" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "device_id" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "token_hash" TEXT NOT NULL,
  "token_hint" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMP(3),
  CONSTRAINT "push_registrations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "push_receipts" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "registration_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "sent_at" TIMESTAMP(3),
  "received_at" TIMESTAMP(3),
  "consulted_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "push_receipts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "mobile_sessions_company_id_user_id_idx" ON "mobile_sessions"("company_id", "user_id");
CREATE INDEX IF NOT EXISTS "mobile_sessions_user_id_revoked_at_idx" ON "mobile_sessions"("user_id", "revoked_at");
CREATE INDEX IF NOT EXISTS "mobile_devices_company_id_user_id_idx" ON "mobile_devices"("company_id", "user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "push_registrations_company_id_device_id_token_hash_key" ON "push_registrations"("company_id", "device_id", "token_hash");
CREATE INDEX IF NOT EXISTS "push_registrations_company_id_user_id_idx" ON "push_registrations"("company_id", "user_id");
CREATE INDEX IF NOT EXISTS "push_receipts_company_id_user_id_created_at_idx" ON "push_receipts"("company_id", "user_id", "created_at");

ALTER TABLE "mobile_sessions" DROP CONSTRAINT IF EXISTS "mobile_sessions_company_id_fkey";
ALTER TABLE "mobile_sessions" ADD CONSTRAINT "mobile_sessions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mobile_sessions" DROP CONSTRAINT IF EXISTS "mobile_sessions_user_id_fkey";
ALTER TABLE "mobile_sessions" ADD CONSTRAINT "mobile_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mobile_devices" DROP CONSTRAINT IF EXISTS "mobile_devices_company_id_fkey";
ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mobile_devices" DROP CONSTRAINT IF EXISTS "mobile_devices_user_id_fkey";
ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "push_registrations" DROP CONSTRAINT IF EXISTS "push_registrations_company_id_fkey";
ALTER TABLE "push_registrations" ADD CONSTRAINT "push_registrations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "push_registrations" DROP CONSTRAINT IF EXISTS "push_registrations_user_id_fkey";
ALTER TABLE "push_registrations" ADD CONSTRAINT "push_registrations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "push_receipts" DROP CONSTRAINT IF EXISTS "push_receipts_company_id_fkey";
ALTER TABLE "push_receipts" ADD CONSTRAINT "push_receipts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "push_receipts" DROP CONSTRAINT IF EXISTS "push_receipts_user_id_fkey";
ALTER TABLE "push_receipts" ADD CONSTRAINT "push_receipts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
