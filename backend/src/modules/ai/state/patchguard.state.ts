import { Annotation } from '@langchain/langgraph';
import type {
  ApprovalDecision,
  ChangedFile,
  DetectedSymbol,
  ExploredFile,
  FindingState,
  FindingVerification,
  HistoryEntry,
  InvestigationTaskState,
  ParsedHunk,
  RelevantCode,
  ReviewOutcome,
  RiskAssessment,
  RiskSignal,
  RoundBase,
  TokenUsage,
  WorkflowStatus,
} from './investigation.types';

const replaceable = <T>(initial: () => T) =>
  Annotation<T>({ reducer: (_current, update) => update, default: initial });
const list = <T>() => replaceable<T[]>(() => []);

/**
 * The state of one investigation. It holds plain JSON only, because LangGraph
 * stores it in PostgreSQL after every step. Apart from history and token
 * usage, a node returns the complete new value of each field it changes.
 */
export const PatchGuardAnnotation = Annotation.Root({
  reviewId: Annotation<string>(),
  repositoryId: Annotation<string>(),
  pullRequestId: Annotation<string>(),
  baseCommitSha: Annotation<string>(),
  headCommitSha: Annotation<string>(),
  changedFiles: list<ChangedFile>(),
  parsedHunks: list<ParsedHunk>(),
  detectedSymbols: list<DetectedSymbol>(),
  riskSignals: list<RiskSignal>(),
  riskCategories: list<RiskAssessment>(),
  investigationTasks: list<InvestigationTaskState>(),
  exploredFiles: list<ExploredFile>(),
  relevantFunctions: list<RelevantCode>(),
  relatedTests: list<string>(),
  /** Findings that still wait for the critic. */
  generatedFindings: list<FindingState>(),
  verifiedFindings: list<FindingState>(),
  rejectedFindings: list<FindingState>(),
  investigationHistory: Annotation<HistoryEntry[]>({
    reducer: (current, update) => [...current, ...update],
    default: () => [],
  }),
  tokenUsage: Annotation<TokenUsage>({
    reducer: (current, update) => ({
      inputTokens: current.inputTokens + update.inputTokens,
      outputTokens: current.outputTokens + update.outputTokens,
      requests: current.requests + update.requests,
    }),
    default: () => ({ inputTokens: 0, outputTokens: 0, requests: 0 }),
  }),
  iterationCount: replaceable<number>(() => 0),
  roundBase: replaceable<RoundBase>(() => ({ iterations: 0, tokens: 0 })),
  verifications: list<FindingVerification>(),
  /** The request that a person has to answer, and the answer. */
  approvalRequestId: replaceable<string | null>(() => null),
  decision: replaceable<ApprovalDecision | null>(() => null),
  outcome: replaceable<ReviewOutcome | null>(() => null),
  finalSummary: replaceable<string>(() => ''),
  workflowStatus: replaceable<WorkflowStatus>(() => 'PLANNING'),
});

export type PatchGuardState = typeof PatchGuardAnnotation.State;
export type PatchGuardUpdate = typeof PatchGuardAnnotation.Update;
