-- CreateEnum
CREATE TYPE "VerificationRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'SKIPPED', 'EXECUTION_FAILED');

-- CreateEnum
CREATE TYPE "VerificationTarget" AS ENUM ('HEAD', 'BASE');

-- CreateEnum
CREATE TYPE "VerificationResultKind" AS ENUM ('FINDING', 'TEST', 'ANALYSIS');

-- CreateEnum
CREATE TYPE "VerificationResultStatus" AS ENUM ('VERIFIED', 'PARTIALLY_VERIFIED', 'NOT_REPRODUCED', 'INCONCLUSIVE', 'EXECUTION_FAILED', 'PASSED', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EDITED', 'PATCHES_REQUESTED', 'REINVESTIGATION_REQUESTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PublicationStatus" AS ENUM ('PUBLISHING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "PatchStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED', 'INVALID');

-- AlterEnum
ALTER TYPE "ReviewRunStatus" ADD VALUE 'AWAITING_APPROVAL';

-- AlterTable
ALTER TABLE "Finding" ADD COLUMN     "editedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "VerificationRun" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "status" "VerificationRunStatus" NOT NULL DEFAULT 'RUNNING',
    "target" "VerificationTarget" NOT NULL DEFAULT 'HEAD',
    "executionEnvironment" TEXT,
    "projectRoot" TEXT NOT NULL DEFAULT '',
    "commitSha" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),
    "duration" INTEGER,
    "exitCode" INTEGER,
    "notes" TEXT[],
    "steps" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "VerificationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationResult" (
    "id" UUID NOT NULL,
    "verificationRunId" UUID NOT NULL,
    "findingId" UUID,
    "kind" "VerificationResultKind" NOT NULL,
    "testName" TEXT NOT NULL,
    "status" "VerificationResultStatus" NOT NULL,
    "output" TEXT,
    "errorOutput" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalRequest" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "requestedBy" UUID,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decidedBy" UUID,
    "decision" JSONB,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMPTZ(3),
    "rejectedAt" TIMESTAMPTZ(3),
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ApprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublishedReview" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "approvalRequestId" UUID NOT NULL,
    "githubReviewId" BIGINT,
    "reviewStatus" "PublicationStatus" NOT NULL DEFAULT 'PUBLISHING',
    "htmlUrl" TEXT,
    "body" TEXT NOT NULL,
    "comments" JSONB NOT NULL,
    "failureReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ(3),
    "publishedBy" UUID,

    CONSTRAINT "PublishedReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SuggestedPatch" (
    "id" UUID NOT NULL,
    "reviewRunId" UUID NOT NULL,
    "findingId" UUID NOT NULL,
    "status" "PatchStatus" NOT NULL DEFAULT 'PROPOSED',
    "filePath" TEXT NOT NULL,
    "startLine" INTEGER NOT NULL,
    "endLine" INTEGER NOT NULL,
    "originalCode" TEXT NOT NULL,
    "suggestedCode" TEXT NOT NULL,
    "unifiedDiff" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "failureReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedBy" UUID,

    CONSTRAINT "SuggestedPatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerificationRun_reviewRunId_startedAt_idx" ON "VerificationRun"("reviewRunId", "startedAt");

-- CreateIndex
CREATE INDEX "VerificationResult_verificationRunId_kind_idx" ON "VerificationResult"("verificationRunId", "kind");

-- CreateIndex
CREATE INDEX "VerificationResult_findingId_idx" ON "VerificationResult"("findingId");

-- CreateIndex
CREATE INDEX "ApprovalRequest_status_expiresAt_idx" ON "ApprovalRequest"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalRequest_reviewRunId_revision_key" ON "ApprovalRequest"("reviewRunId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "PublishedReview_approvalRequestId_key" ON "PublishedReview"("approvalRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "PublishedReview_githubReviewId_key" ON "PublishedReview"("githubReviewId");

-- CreateIndex
CREATE INDEX "PublishedReview_reviewRunId_createdAt_idx" ON "PublishedReview"("reviewRunId", "createdAt");

-- CreateIndex
CREATE INDEX "SuggestedPatch_reviewRunId_createdAt_idx" ON "SuggestedPatch"("reviewRunId", "createdAt");

-- CreateIndex
CREATE INDEX "SuggestedPatch_findingId_idx" ON "SuggestedPatch"("findingId");

-- AddForeignKey
ALTER TABLE "VerificationRun" ADD CONSTRAINT "VerificationRun_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationResult" ADD CONSTRAINT "VerificationResult_verificationRunId_fkey" FOREIGN KEY ("verificationRunId") REFERENCES "VerificationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationResult" ADD CONSTRAINT "VerificationResult_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_requestedBy_fkey" FOREIGN KEY ("requestedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_decidedBy_fkey" FOREIGN KEY ("decidedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishedReview" ADD CONSTRAINT "PublishedReview_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishedReview" ADD CONSTRAINT "PublishedReview_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "ApprovalRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishedReview" ADD CONSTRAINT "PublishedReview_publishedBy_fkey" FOREIGN KEY ("publishedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuggestedPatch" ADD CONSTRAINT "SuggestedPatch_reviewRunId_fkey" FOREIGN KEY ("reviewRunId") REFERENCES "ReviewRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuggestedPatch" ADD CONSTRAINT "SuggestedPatch_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuggestedPatch" ADD CONSTRAINT "SuggestedPatch_decidedBy_fkey" FOREIGN KEY ("decidedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prisma cannot describe a partial index in the schema.
-- A review waits for one decision at a time, also when two requests arrive together.
CREATE UNIQUE INDEX "ApprovalRequest_one_pending" ON "ApprovalRequest" ("reviewRunId") WHERE "status" = 'PENDING';
