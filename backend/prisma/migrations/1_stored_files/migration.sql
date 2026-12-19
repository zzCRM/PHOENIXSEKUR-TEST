-- CreateTable
CREATE TABLE "stored_files" (
    "id" TEXT NOT NULL,
    "company_id" TEXT,
    "storage_key" TEXT NOT NULL,
    "original_name" TEXT,
    "mime" TEXT,
    "size_bytes" INTEGER,
    "uploaded_by_id" TEXT,
    "owner_status" TEXT NOT NULL DEFAULT 'owned',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stored_files_storage_key_key" ON "stored_files"("storage_key");

-- CreateIndex
CREATE INDEX "stored_files_company_id_idx" ON "stored_files"("company_id");

