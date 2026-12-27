export const REVIEW_QUEUE = 'ai-reviews';
export const INVESTIGATE_JOB = 'investigate';
export const RECOVER_REVIEWS_JOB = 'recover-reviews';

export const REVIEW_JOB_ATTEMPTS = 3;
export const REVIEW_JOB_BACKOFF_MS = 30_000;

/** Values of InvestigationHistory.action, which are also the event names of the live stream. */
export const ReviewEvent = {
  ReviewStarted: 'review_started',
  ReviewResumed: 'review_resumed',
  DiffAnalysisStarted: 'diff_analysis_started',
  RiskDetected: 'risk_detected',
  CodeExplorationStarted: 'code_exploration_started',
  AgentCompleted: 'agent_completed',
  FindingGenerated: 'finding_generated',
  FindingAccepted: 'finding_accepted',
  FindingRejected: 'finding_rejected',
  IterationStarted: 'iteration_started',
  VerificationStarted: 'verification_started',
  VerificationCompleted: 'verification_completed',
  ApprovalRequested: 'approval_requested',
  ApprovalDecided: 'approval_decided',
  PatchesGenerated: 'patches_generated',
  PatchDecided: 'patch_decided',
  ReviewPublished: 'review_published',
  InvestigationCompleted: 'investigation_completed',
  ReviewFailed: 'review_failed',
  ReviewCancelled: 'review_cancelled',
} as const;
export type ReviewEvent = (typeof ReviewEvent)[keyof typeof ReviewEvent];
