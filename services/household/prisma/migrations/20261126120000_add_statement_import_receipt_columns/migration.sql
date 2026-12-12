-- AlterTable
ALTER TABLE "StatementImport"
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "rowCount" INTEGER,
  ADD COLUMN "linkedCount" INTEGER,
  ADD COLUMN "uncategorizedCount" INTEGER,
  ADD COLUMN "periodStart" DATE,
  ADD COLUMN "periodEnd" DATE;

-- CreateIndex
CREATE INDEX "StatementImport_householdId_confirmedAt_idx" ON "StatementImport"("householdId", "confirmedAt");

-- CreateIndex
CREATE INDEX "HouseholdTransaction_importBatchId_idx" ON "HouseholdTransaction"("importBatchId");
