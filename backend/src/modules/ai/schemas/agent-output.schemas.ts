import { FindingCategory, FindingSeverity, InvestigationPriority, RiskCategory, VerificationStatus } from '@prisma/client';
import { z } from 'zod';

/** Long answers are shortened instead of rejected, because a retry costs more than it gains. */
const text = (max: number) => z.string().transform((value) => value.trim().slice(0, max));
const listOf = <T extends z.ZodType>(item: T, max: number) => z.array(item).transform((items) => items.slice(0, max));
const line = z.number().transform(Math.trunc);
const probability = z.number().min(0).max(1).describe('From 0 to 1');

export const plannerOutputSchema = z.object({
  tasks: listOf(
    z.object({
      filePath: text(500).describe('A changed file, exactly as listed'),
      symbol: text(200).describe('A changed function or class, exactly as listed. Empty for the whole file.'),
      riskCategory: z.enum(RiskCategory),
      hypothesis: text(500).describe('One specific way in which this change could be wrong'),
      priority: z.enum(InvestigationPriority),
      reason: text(500).describe('What in the diff led to the hypothesis'),
    }),
    50,
  ),
});
export type PlannerOutput = z.output<typeof plannerOutputSchema>;

export const classifierOutputSchema = z.object({
  assessments: listOf(
    z.object({
      taskId: text(100),
      decision: z.enum(['INVESTIGATE', 'DISMISS']),
      riskCategory: z.enum(RiskCategory),
      priority: z.enum(InvestigationPriority),
      rationale: text(400),
    }),
    100,
  ),
});
export type ClassifierOutput = z.output<typeof classifierOutputSchema>;

const contextRequestSchema = z.object({
  symbol: text(200).describe('A function, method or class name'),
  filePath: text(500).describe('Its file when known, else empty'),
  reason: text(300),
});

export const generatorOutputSchema = z.object({
  findings: listOf(
    z.object({
      title: text(200),
      category: z.enum(FindingCategory),
      severity: z.enum(FindingSeverity),
      assessment: z.enum(VerificationStatus),
      filePath: text(500),
      lineNumber: line.describe('First affected line, as printed in front of the code'),
      endLine: line.describe('Last affected line'),
      description: text(2_000).describe('What goes wrong, with which input or sequence of events'),
      evidence: listOf(
        z.object({
          filePath: text(500),
          startLine: line,
          endLine: line,
          quote: text(1_000).describe('Code copied exactly, without the line number in front'),
          source: z.enum(['HEAD', 'REMOVED']).describe('REMOVED for lines that the pull request deleted'),
        }),
        6,
      ),
      impact: text(1_000),
      suggestedFix: text(2_000),
      confidence: probability,
      relatedSymbols: listOf(text(200), 10),
    }),
    5,
  ),
  contextRequests: listOf(contextRequestSchema, 5).describe('Code that is missing to reach a decision. Usually empty.'),
  conclusion: text(600),
});
export type GeneratorOutput = z.output<typeof generatorOutputSchema>;

export const criticOutputSchema = z.object({
  reviews: listOf(
    z.object({
      findingId: text(100),
      verdict: z.enum(['SUPPORTED', 'REJECTED', 'UNCERTAIN']),
      rejectionReason: z
        .enum(['NONE', 'VAGUE', 'STYLISTIC', 'UNSUPPORTED_ASSUMPTION', 'NOT_INTRODUCED_BY_PR', 'FALSE_POSITIVE', 'DUPLICATE'])
        .describe('NONE unless the verdict is REJECTED'),
      introducedByPullRequest: z.boolean(),
      explanation: text(1_000),
      fixAssessment: z.enum(['CORRECT', 'INCOMPLETE', 'WRONG']),
      severity: z.enum(FindingSeverity),
      confidence: probability,
      contextRequests: listOf(contextRequestSchema, 3),
    }),
    20,
  ),
});
export type CriticOutput = z.output<typeof criticOutputSchema>;

export const patchOutputSchema = z.object({
  fixable: z.boolean().describe('False when the problem cannot be fixed in this one file'),
  edits: listOf(
    z.object({
      startLine: line.describe('First line to replace, as printed in front of the code'),
      endLine: line.describe('Last line to replace'),
      original: z.string().max(8_000).describe('The replaced lines, copied exactly and without line numbers'),
      replacement: z.string().max(8_000).describe('The new lines with their indentation. Empty to delete the lines.'),
    }),
    5,
  ),
  explanation: text(1_000).describe('What the change does and why it solves the problem'),
});
export type PatchOutput = z.output<typeof patchOutputSchema>;
