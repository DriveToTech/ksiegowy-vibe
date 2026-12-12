CREATE TABLE "StatementImport" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "rows" JSONB,
    "selectionDigest" TEXT,
    "createdCount" INTEGER,
    CONSTRAINT "StatementImport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StatementImport_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StatementImport_householdId_accountId_fkey" FOREIGN KEY ("householdId", "accountId") REFERENCES "HouseholdAccount"("householdId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "StatementImport_expiresAt_idx" ON "StatementImport"("expiresAt");
CREATE INDEX "StatementImport_householdId_accountId_idx" ON "StatementImport"("householdId", "accountId");
