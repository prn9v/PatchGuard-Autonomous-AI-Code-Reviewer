import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../../../config/configuration';
import { APP_CONFIG } from '../../../shared/constants/injection-tokens';
import { analyzeFiles } from '../../ai/agents/diff-planner.agent';
import { findRiskSignals } from '../../ai/tools/risk-rules';
import type { BenchmarkFixture } from '../benchmark/fixture';
import type { EngineResult, ReviewEngine } from './engine';
import { readerFor } from './fixture-repository';

/**
 * Reports every static rule that suggests a defect, without asking a model.
 * It needs no key and always gives the same result. Gemini is only worth its
 * price if it does better than this.
 */
@Injectable()
export class StaticRulesEngine implements ReviewEngine {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async review(fixture: BenchmarkFixture): Promise<EngineResult> {
    const startedAt = performance.now();
    const limits = this.config.investigation;
    const analyzed = await analyzeFiles(fixture.pullRequest.files, { reader: readerFor(fixture, limits), limits });
    const findings = findRiskSignals(analyzed)
      .filter(({ supports }) => supports.length > 0)
      .map(({ message, supports, filePath, startLine, endLine }) => ({
        title: message,
        description: message,
        impact: '',
        category: supports[0]!,
        severity: 'MEDIUM' as const,
        filePath,
        lineNumber: startLine,
        endLine,
        confidence: 0.5,
      }));
    return { findings, latency: performance.now() - startedAt, agentSteps: 1, failedSteps: 0 };
  }
}
