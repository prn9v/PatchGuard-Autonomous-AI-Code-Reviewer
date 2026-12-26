import type { Prisma } from '@prisma/client';
import type { InvestigationLimits } from '../../../config/configuration';
import type { ReviewEvent } from '../../../shared/constants/reviews';
import type { PullRequestRef } from '../../github/github-api.service';
import type { GeminiService } from '../gemini/gemini.service';
import type { TokenMeter } from '../gemini/token-meter';
import type { TokenUsage } from '../state/investigation.types';
import type { PatchGuardState, PatchGuardUpdate } from '../state/patchguard.state';
import type { RepositoryReader } from '../tools/repository-reader';

export interface PullRequestContext {
  title: string;
  description: string | null;
  files: {
    filename: string;
    previousFilename: string | null;
    status: string;
    additions: number;
    deletions: number;
    patch: string | null;
  }[];
}

/** What an agent can use besides the state. None of it is stored in checkpoints. */
export interface AgentContext {
  pullRequest: PullRequestContext;
  /** Where the pull request is on GitHub. */
  ref: PullRequestRef;
  reader: RepositoryReader;
  gemini: Pick<GeminiService, 'generate'>;
  limits: InvestigationLimits;
  meter: TokenMeter;
  signal: AbortSignal;
  /**
   * Writes something before the agent is finished, while this worker still
   * holds the review. Throws when it was cancelled or taken over.
   */
  record: (work: (tx: Prisma.TransactionClient) => Promise<void>) => Promise<void>;
}

export interface ReviewEventInput {
  action: ReviewEvent;
  details: Prisma.InputJsonObject;
}

export interface AgentResult {
  update: PatchGuardUpdate;
  /** For the execution log, in a few words. */
  input: string;
  output: string;
  events?: ReviewEventInput[];
  /**
   * Writes domain records. Runs in the same transaction as the execution log.
   * It must replace what an earlier, interrupted attempt of this step wrote.
   */
  persist?: (tx: Prisma.TransactionClient) => Promise<void>;
}

export interface InvestigationAgent {
  readonly name: string;
  /** Announced before the agent starts. */
  readonly startEvent?: ReviewEvent;
  run(state: PatchGuardState, context: AgentContext): Promise<AgentResult>;
}

export const usedTokens = ({ tokenUsage }: PatchGuardState): number => tokenUsage.inputTokens + tokenUsage.outputTokens;

/** Whether this round of investigation has used up its token budget, including the step that is running. */
export const budgetSpent = (state: PatchGuardState, limits: InvestigationLimits, running?: TokenUsage): boolean =>
  usedTokens(state) - state.roundBase.tokens +
    (running ? running.inputTokens + running.outputTokens : 0) >=
  limits.maxTokensPerReview;
