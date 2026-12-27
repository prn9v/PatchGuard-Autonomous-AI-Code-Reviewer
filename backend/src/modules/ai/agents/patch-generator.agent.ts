import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ReviewEvent } from '../../../shared/constants/reviews';
import { buildPatch } from '../patches/patch-builder';
import { PATCH_PROMPT } from '../prompts/prompts';
import { patchOutputSchema } from '../schemas/agent-output.schemas';
import type { FindingState } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { addedLinesOf, ContextBuilder, renderCode } from '../tools/context-builder';
import type { AgentContext, AgentResult, InvestigationAgent } from './agent';
import { addTaskCode } from './task-context';

export const MAX_PATCHES = 10;
/** A second try learns why the first one was refused. */
const MAX_TRIES = 2;
const LINES_AROUND = 150;

type PatchRow = Prisma.SuggestedPatchCreateManyInput;

/**
 * Writes fixes for the findings that a person chose. Gemini only names lines
 * and their replacement. PatchGuard checks them, builds the diff itself, and
 * stores it as a suggestion. Nothing is sent to the repository.
 */
@Injectable()
export class PatchGeneratorAgent implements InvestigationAgent {
  readonly name = 'Patch Generator';

  async run(state: PatchGuardState, context: AgentContext): Promise<AgentResult> {
    const wanted = new Set(state.decision?.action === 'GENERATE_PATCHES' ? state.decision.findingIds : []);
    const findings = state.verifiedFindings.filter(({ findingId }) => wanted.has(findingId)).slice(0, MAX_PATCHES);
    const patches = await Promise.all(findings.map((finding) => this.fix(finding, state, context)));
    const valid = patches.filter(({ status }) => status === 'PROPOSED').length;
    return {
      update: { workflowStatus: 'AWAITING_APPROVAL' },
      input: `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}`,
      output: `${valid} fixes suggested, ${patches.length - valid} refused`,
      events: [{ action: ReviewEvent.PatchesGenerated, details: { suggested: valid, refused: patches.length - valid } }],
      persist: async (tx) => {
        const findingId = { in: findings.map((finding) => finding.findingId) };
        await tx.suggestedPatch.deleteMany({ where: { findingId, status: { in: ['PROPOSED', 'INVALID'] } } });
        await tx.suggestedPatch.createMany({ data: patches });
      },
    };
  }

  private async fix(finding: FindingState, state: PatchGuardState, context: AgentContext): Promise<PatchRow> {
    const { filePath, lineNumber, endLine } = finding;
    const row = { reviewRunId: state.reviewId, findingId: finding.findingId, filePath };
    const empty = { startLine: lineNumber, endLine, originalCode: '', suggestedCode: '', unifiedDiff: '', explanation: '' };
    const refuse = (failureReason: string, explanation = ''): PatchRow => ({ ...row, ...empty, explanation, status: 'INVALID', failureReason });

    const [file, raw] = [await context.reader.read(filePath), await context.reader.raw(filePath)];
    if (!file || raw === null) return refuse('The file cannot be read at the reviewed commit.');

    let problem = '';
    for (let attempt = 1; ; attempt += 1) {
      const builder = new ContextBuilder(context.limits.maxContextTokens);
      builder.untrusted('finding', JSON.stringify(describe(finding), null, 1));
      const code = renderCode(file, lineNumber - LINES_AROUND, endLine + LINES_AROUND, addedLinesOf(state.parsedHunks, filePath));
      builder.untrusted(`file ${filePath}`, code);
      const origin = state.investigationTasks.find(({ id }) => id === finding.taskId);
      if (origin) await addTaskCode(builder, state, [origin], context.reader);
      if (problem) builder.note(`Your previous suggestion was refused: ${problem} Correct it.`);
      const { fixable, edits, explanation } = await context.gemini.generate({
        schema: patchOutputSchema,
        system: PATCH_PROMPT,
        prompt: builder.build(),
        meter: context.meter,
        signal: context.signal,
      });
      if (!fixable) return refuse('Gemini found no safe fix within this file.', explanation);
      const result = buildPatch(filePath, raw, edits);
      if (result.ok) return { ...row, ...result.patch, explanation, status: 'PROPOSED' };
      problem = result.reason;
      if (attempt >= MAX_TRIES) return refuse(problem, explanation);
    }
  }
}

const describe = ({ title, description, impact, lineNumber, endLine, suggestedFix }: FindingState) => ({
  title,
  description,
  impact,
  lineNumber,
  endLine,
  suggestedFix,
});
