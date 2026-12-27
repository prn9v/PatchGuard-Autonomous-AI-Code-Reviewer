-- CreateEnum
CREATE TYPE "LLMProvider" AS ENUM ('GEMINI');

-- CreateEnum
CREATE TYPE "EvaluationEngine" AS ENUM ('GEMINI', 'STATIC_RULES');

-- CreateEnum
CREATE TYPE "EvaluationStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EvaluationResultStatus" AS ENUM ('COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "BugGroup" AS ENUM ('SECURITY', 'LOGIC', 'REGRESSION', 'CONCURRENCY', 'CLEAN');

-- CreateTable
CREATE TABLE "LLMUsageLog" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID,
    "evaluationRunId" UUID,
    "agentName" TEXT NOT NULL,
    "provider" "LLMProvider" NOT NULL DEFAULT 'GEMINI',
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "estimatedCost" DECIMAL(14,8),
    "executionTime" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LLMUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationRun" (
    "id" UUID NOT NULL,
    "benchmarkName" TEXT NOT NULL,
    "datasetVersion" TEXT NOT NULL,
    "engine" "EvaluationEngine" NOT NULL,
    "model" TEXT,
    "groups" "BugGroup"[] DEFAULT ARRAY[]::"BugGroup"[],
    "judgeEnabled" BOOLEAN NOT NULL DEFAULT false,
    "judgeAccuracy" DOUBLE PRECISION,
    "totalFixtures" INTEGER NOT NULL,
    "completedFixtures" INTEGER NOT NULL DEFAULT 0,
    "status" "EvaluationStatus" NOT NULL DEFAULT 'PENDING',
    "failureReason" TEXT,
    "precision" DOUBLE PRECISION,
    "recall" DOUBLE PRECISION,
    "f1Score" DOUBLE PRECISION,
    "falsePositiveRate" DOUBLE PRECISION,
    "requestedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "EvaluationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationResult" (
    "id" UUID NOT NULL,
    "evaluationRunId" UUID NOT NULL,
    "fixtureId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "group" "BugGroup" NOT NULL,
    "bugCategory" TEXT,
    "language" TEXT NOT NULL,
    "isCleanPR" BOOLEAN NOT NULL,
    "status" "EvaluationResultStatus" NOT NULL,
    "failureReason" TEXT,
    "passed" BOOLEAN NOT NULL,
    "precision" DOUBLE PRECISION,
    "recall" DOUBLE PRECISION,
    "f1Score" DOUBLE PRECISION,
    "truePositives" INTEGER NOT NULL,
    "falsePositives" INTEGER NOT NULL,
    "falseNegatives" INTEGER NOT NULL,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "judgedMatches" INTEGER NOT NULL DEFAULT 0,
    "latency" INTEGER NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "tokenUsage" INTEGER NOT NULL DEFAULT 0,
    "estimatedCost" DECIMAL(14,8),
    "agentSteps" INTEGER NOT NULL DEFAULT 0,
    "failedSteps" INTEGER NOT NULL DEFAULT 0,
    "expected" JSONB NOT NULL,
    "findings" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvaluationResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemMetric" (
    "id" UUID NOT NULL,
    "metricName" TEXT NOT NULL,
    "metricValue" DOUBLE PRECISION NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemMetric_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LLMUsageLog_reviewRunId_idx" ON "LLMUsageLog"("reviewRunId");

-- CreateIndex
CREATE INDEX "LLMUsageLog_evaluationRunId_idx" ON "LLMUsageLog"("evaluationRunId");

-- CreateIndex
CREATE INDEX "LLMUsageLog_createdAt_idx" ON "LLMUsageLog"("createdAt");

-- CreateIndex
CREATE INDEX "EvaluationRun_status_completedAt_idx" ON "EvaluationRun"("status", "completedAt");

-- CreateIndex
CREATE INDEX "EvaluationRun_createdAt_idx" ON "EvaluationRun"("createdAt");

-- CreateIndex
CREATE INDEX "EvaluationResult_evaluationRunId_group_idx" ON "EvaluationResult"("evaluationRunId", "group");

-- CreateIndex
CREATE UNIQUE INDEX "EvaluationResult_evaluationRunId_fixtureId_key" ON "EvaluationResult"("evaluationRunId", "fixtureId");

-- CreateIndex
CREATE INDEX "SystemMetric_metricName_recordedAt_idx" ON "SystemMetric"("metricName", "recordedAt");

-- CreateIndex
CREATE INDEX "SystemMetric_recordedAt_idx" ON "SystemMetric"("recordedAt");

-- CreateIndex
CREATE INDEX "AgentExecutionLog_createdAt_idx" ON "AgentExecutionLog"("createdAt");

-- CreateIndex
CREATE INDEX "ReviewRun_startedAt_idx" ON "ReviewRun"("startedAt");

-- CreateIndex
CREATE INDEX "VerificationRun_startedAt_idx" ON "VerificationRun"("startedAt");

-- AddForeignKey
ALTER TABLE "LLMUsageLog" ADD CONSTRAINT "LLMUsageLog_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LLMUsageLog" ADD CONSTRAINT "LLMUsageLog_evaluationRunId_fkey" FOREIGN KEY ("evaluationRunId") REFERENCES "EvaluationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationResult" ADD CONSTRAINT "EvaluationResult_evaluationRunId_fkey" FOREIGN KEY ("evaluationRunId") REFERENCES "EvaluationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Token usage from before this table existed: one row per agent step, without a cost.
INSERT INTO "LLMUsageLog" ("id", "reviewRunId", "agentName", "provider", "model", "inputTokens", "outputTokens", "estimatedCost", "executionTime", "createdAt")
SELECT gen_random_uuid(), "reviewRunId", "agentName", 'GEMINI', "model", "inputTokens", "outputTokens", NULL, "executionTime", "createdAt"
FROM "AgentExecutionLog"
WHERE "model" IS NOT NULL AND "inputTokens" + "outputTokens" > 0;
