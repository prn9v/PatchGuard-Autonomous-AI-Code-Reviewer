-- CreateEnum
CREATE TYPE "RiskCategory" AS ENUM ('AUTHENTICATION_AUTHORIZATION', 'PAYMENTS', 'DATABASE', 'PUBLIC_API', 'ASYNC_WORKERS', 'CONCURRENCY', 'ERROR_HANDLING', 'INPUT_VALIDATION', 'CONFIGURATION', 'BUSINESS_LOGIC');

-- CreateEnum
CREATE TYPE "InvestigationPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "InvestigationTaskStatus" AS ENUM ('PENDING', 'EXPLORED', 'COMPLETED', 'DISMISSED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "FindingCategory" AS ENUM ('LOGIC_BUG', 'SECURITY_VULNERABILITY', 'MISSING_AUTHENTICATION', 'MISSING_AUTHORIZATION', 'SQL_INJECTION', 'API_CONTRACT', 'ERROR_HANDLING', 'DATABASE_CONSISTENCY', 'CONCURRENCY', 'RACE_CONDITION', 'PAYMENT_STATE_TRANSITION', 'REGRESSION');

-- CreateEnum
CREATE TYPE "FindingSeverity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('CONFIRMED', 'POTENTIAL', 'INSUFFICIENT_EVIDENCE');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('CANDIDATE', 'ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AgentExecutionStatus" AS ENUM ('SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "ReviewRun" ADD COLUMN     "attempt" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cancelledByUser" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "failureReason" TEXT,
ADD COLUMN     "progress" JSONB,
ADD COLUMN     "threadId" TEXT;

-- CreateTable
CREATE TABLE "Finding" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "taskId" UUID,
    "filePath" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "endLine" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "FindingCategory" NOT NULL,
    "severity" "FindingSeverity" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "evidence" JSONB NOT NULL,
    "impact" TEXT NOT NULL,
    "suggestedFix" TEXT,
    "relatedSymbols" TEXT[],
    "verificationStatus" "VerificationStatus" NOT NULL,
    "status" "FindingStatus" NOT NULL DEFAULT 'CANDIDATE',
    "rejectionReason" TEXT,
    "criticNotes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Finding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestigationTask" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "taskDescription" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "symbol" TEXT,
    "riskCategory" "RiskCategory" NOT NULL,
    "priority" "InvestigationPriority" NOT NULL,
    "status" "InvestigationTaskStatus" NOT NULL DEFAULT 'PENDING',
    "iteration" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestigationTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentExecutionLog" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "agentName" TEXT NOT NULL,
    "inputSummary" TEXT NOT NULL,
    "outputSummary" TEXT NOT NULL,
    "executionTime" INTEGER NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "model" TEXT,
    "status" "AgentExecutionStatus" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentExecutionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestigationHistory" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestigationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Finding_reviewRunId_status_severity_idx" ON "Finding"("reviewRunId", "status", "severity");

-- CreateIndex
CREATE INDEX "Finding_reviewRunId_category_idx" ON "Finding"("reviewRunId", "category");

-- CreateIndex
CREATE INDEX "Finding_taskId_idx" ON "Finding"("taskId");

-- CreateIndex
CREATE INDEX "InvestigationTask_reviewRunId_iteration_idx" ON "InvestigationTask"("reviewRunId", "iteration");

-- CreateIndex
CREATE INDEX "AgentExecutionLog_reviewRunId_createdAt_idx" ON "AgentExecutionLog"("reviewRunId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvestigationHistory_sequence_key" ON "InvestigationHistory"("sequence");

-- CreateIndex
CREATE INDEX "InvestigationHistory_reviewRunId_sequence_idx" ON "InvestigationHistory"("reviewRunId", "sequence");

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "InvestigationTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationTask" ADD CONSTRAINT "InvestigationTask_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentExecutionLog" ADD CONSTRAINT "AgentExecutionLog_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationHistory" ADD CONSTRAINT "InvestigationHistory_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
