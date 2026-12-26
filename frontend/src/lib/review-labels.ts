import type { BadgeVariant } from "@/components/ui/badge";
import type {
  ApprovalStatus,
  FindingCategory,
  InvestigationTask,
  Priority,
  PublishedReview,
  RiskCategory,
  SandboxVerdict,
  Severity,
  SuggestedPatch,
  VerificationRun,
  VerificationStatus,
  VerificationStep,
} from "@/types/api";

interface Label {
  label: string;
  variant: BadgeVariant;
}

export const SEVERITY: Record<Severity, Label> = {
  CRITICAL: { label: "Critical", variant: "destructive" },
  HIGH: { label: "High", variant: "destructive" },
  MEDIUM: { label: "Medium", variant: "warning" },
  LOW: { label: "Low", variant: "info" },
};

export const PRIORITY: Record<Priority, Label> = {
  HIGH: { label: "High", variant: "destructive" },
  MEDIUM: { label: "Medium", variant: "warning" },
  LOW: { label: "Low", variant: "neutral" },
};

export const VERIFICATION: Record<VerificationStatus, Label & { hint: string }> = {
  CONFIRMED: { label: "Confirmed", variant: "success", hint: "A static code check supports this finding." },
  POTENTIAL: { label: "Potential", variant: "neutral", hint: "Backed by quoted code, but not proven." },
  INSUFFICIENT_EVIDENCE: { label: "Not enough evidence", variant: "neutral", hint: "It could not be decided." },
};

export const VERDICT: Record<SandboxVerdict, Label> = {
  VERIFIED: { label: "Verified by a test", variant: "success" },
  PARTIALLY_VERIFIED: { label: "Partially verified", variant: "info" },
  NOT_REPRODUCED: { label: "Not reproduced", variant: "neutral" },
  INCONCLUSIVE: { label: "Inconclusive", variant: "neutral" },
  EXECUTION_FAILED: { label: "Could not be tested", variant: "warning" },
};

export const VERIFICATION_RUN: Record<VerificationRun["status"], Label> = {
  RUNNING: { label: "Running", variant: "info" },
  COMPLETED: { label: "Completed", variant: "success" },
  SKIPPED: { label: "Nothing was run", variant: "neutral" },
  EXECUTION_FAILED: { label: "Could not run", variant: "warning" },
};

export const STEP_OUTCOME: Record<VerificationStep["outcome"], Label> = {
  PASSED: { label: "Passed", variant: "success" },
  FAILED: { label: "Failed", variant: "destructive" },
  ERROR: { label: "Could not run", variant: "warning" },
  TIMEOUT: { label: "Took too long", variant: "warning" },
  OUT_OF_MEMORY: { label: "Out of memory", variant: "warning" },
};

export const APPROVAL: Record<ApprovalStatus, Label> = {
  PENDING: { label: "Waiting", variant: "warning" },
  APPROVED: { label: "Approved", variant: "success" },
  REJECTED: { label: "Rejected", variant: "destructive" },
  EDITED: { label: "Findings changed", variant: "info" },
  PATCHES_REQUESTED: { label: "Fixes requested", variant: "info" },
  REINVESTIGATION_REQUESTED: { label: "Investigated again", variant: "info" },
  EXPIRED: { label: "Expired", variant: "neutral" },
  CANCELLED: { label: "Withdrawn", variant: "neutral" },
};

export const PATCH_STATUS: Record<SuggestedPatch["status"], Label> = {
  PROPOSED: { label: "Waiting for a decision", variant: "warning" },
  APPROVED: { label: "Approved", variant: "success" },
  REJECTED: { label: "Rejected", variant: "neutral" },
  INVALID: { label: "Refused by checks", variant: "neutral" },
};

export const PUBLICATION: Record<PublishedReview["reviewStatus"], Label> = {
  PUBLISHING: { label: "Being published", variant: "info" },
  PUBLISHED: { label: "Published", variant: "success" },
  FAILED: { label: "Not published", variant: "destructive" },
};

export const TASK_STATUS: Record<InvestigationTask["status"], Label> = {
  PENDING: { label: "Planned", variant: "neutral" },
  EXPLORED: { label: "Code collected", variant: "info" },
  COMPLETED: { label: "Checked", variant: "success" },
  DISMISSED: { label: "Low risk", variant: "neutral" },
  SKIPPED: { label: "Skipped", variant: "warning" },
};

export const CATEGORY: Record<FindingCategory, string> = {
  LOGIC_BUG: "Logic bug",
  SECURITY_VULNERABILITY: "Security",
  MISSING_AUTHENTICATION: "Missing authentication",
  MISSING_AUTHORIZATION: "Missing authorization",
  SQL_INJECTION: "SQL injection",
  API_CONTRACT: "API contract",
  ERROR_HANDLING: "Error handling",
  DATABASE_CONSISTENCY: "Database consistency",
  CONCURRENCY: "Concurrency",
  RACE_CONDITION: "Race condition",
  PAYMENT_STATE_TRANSITION: "Payment state",
  REGRESSION: "Regression",
};

export const RISK_CATEGORY: Record<RiskCategory, string> = {
  AUTHENTICATION_AUTHORIZATION: "Authentication and authorization",
  PAYMENTS: "Payments",
  DATABASE: "Database",
  PUBLIC_API: "Public API",
  ASYNC_WORKERS: "Background jobs",
  CONCURRENCY: "Concurrency",
  ERROR_HANDLING: "Error handling",
  INPUT_VALIDATION: "Input validation",
  CONFIGURATION: "Configuration",
  BUSINESS_LOGIC: "Business logic",
};

const REJECTION: Record<string, string> = {
  UNKNOWN_FILE: "The file does not exist",
  INVALID_LINES: "The lines do not exist",
  EVIDENCE_NOT_FOUND: "The quoted code does not exist",
  NOT_RELATED_TO_CHANGE: "Not related to this change",
  VAGUE: "Too vague",
  STYLISTIC: "Only a matter of style",
  UNSUPPORTED_ASSUMPTION: "Based on an assumption",
  NOT_INTRODUCED_BY_PR: "Existed before this pull request",
  FALSE_POSITIVE: "False alarm",
  DUPLICATE: "Duplicate",
  INSUFFICIENT_EVIDENCE: "Not enough evidence",
  SUPERSEDED: "Investigated again",
  EXCLUDED_BY_PERSON: "Left out by a person",
};

export const rejectionLabel = (reason: string | null): string => REJECTION[reason ?? ""] ?? "Rejected";
