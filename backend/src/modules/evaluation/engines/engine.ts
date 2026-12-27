import type { GeminiCall } from '../../ai/gemini/token-meter';
import type { BenchmarkFixture } from '../benchmark/fixture';
import type { ReportedFinding } from '../scoring/matcher';

export interface EngineResult {
  findings: ReportedFinding[];
  /** Milliseconds. */
  latency: number;
  agentSteps: number;
  failedSteps: number;
  /** Why the review of this fixture ended early. */
  error?: unknown;
}

/** Called after each step that asked Gemini, also when the step failed or was interrupted. */
export type UsageListener = (agentName: string, calls: GeminiCall[]) => Promise<void>;

/** Reviews the pull request of a fixture. Sees nothing of what is expected. */
export interface ReviewEngine {
  review(fixture: BenchmarkFixture, signal: AbortSignal, onUsage: UsageListener): Promise<EngineResult>;
}
