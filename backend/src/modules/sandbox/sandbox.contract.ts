import { z } from 'zod';

/**
 * What the sandbox service answers: see sandbox/src/contract.ts. It is checked
 * here again, because parts of it were written by the code under test.
 */

const count = z.int().nonnegative();

export const testCaseSchema = z.object({
  name: z.string(),
  file: z.string().nullable(),
  status: z.enum(['PASSED', 'FAILED', 'SKIPPED']),
  message: z.string().nullable(),
});
export type SandboxTest = z.output<typeof testCaseSchema>;

export const issueSchema = z.object({
  tool: z.string(),
  rule: z.string().nullable(),
  file: z.string(),
  line: count,
  message: z.string(),
});
export type SandboxIssue = z.output<typeof issueSchema>;

export const stepSchema = z.object({
  kind: z.enum(['install', 'test', 'analysis']),
  tool: z.string(),
  command: z.array(z.string()),
  outcome: z.enum(['PASSED', 'FAILED', 'ERROR', 'TIMEOUT', 'OUT_OF_MEMORY']),
  exitCode: z.int().nullable(),
  durationMs: z.number().nonnegative(),
  stdout: z.string(),
  stderr: z.string(),
  tests: z.array(testCaseSchema).max(1_000),
  testCount: count,
  issues: z.array(issueSchema).max(1_000),
});
export type SandboxStep = z.output<typeof stepSchema>;

export const projectSchema = z.object({
  ecosystem: z.enum(['node', 'python', 'java']),
  root: z.string(),
  environment: z.string(),
  notes: z.array(z.string()),
  steps: z.array(stepSchema),
});
export type SandboxProject = z.output<typeof projectSchema>;

export const runResultSchema = z.object({
  commitSha: z.string(),
  projects: z.array(projectSchema),
  notes: z.array(z.string()),
});
export type SandboxResult = z.output<typeof runResultSchema>;

export const runViewSchema = z.object({
  id: z.string(),
  state: z.enum(['WAITING_FOR_SOURCE', 'QUEUED', 'RUNNING', 'FINISHED', 'FAILED']),
  result: runResultSchema.nullable(),
  error: z.string().nullable(),
});

export interface SandboxRequest {
  commitSha: string;
  changedFiles: string[];
  testFiles: string[];
  analysis: boolean;
}
