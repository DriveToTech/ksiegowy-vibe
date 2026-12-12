-- DropIndex
DROP INDEX "GoalAutomationRule_householdId_deletedAt_idx";

-- DropIndex
DROP INDEX "GoalAutomationRule_roundUpCursor_idx";

-- RenameForeignKey
ALTER TABLE "InvestmentTransaction" RENAME CONSTRAINT "InvestmentTransaction_position_fkey" TO "InvestmentTransaction_householdId_positionId_fkey";
