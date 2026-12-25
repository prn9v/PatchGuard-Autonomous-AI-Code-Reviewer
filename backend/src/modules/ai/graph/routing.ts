import { openInvestigations } from '../agents/finding-generator.agent';
import type { PatchGuardState } from '../state/patchguard.state';

export const Step = {
  Planner: 'diff_context_planner',
  Explorer: 'code_symbol_explorer',
  Classifier: 'risk_classifier',
  Generator: 'finding_generator',
  Critic: 'finding_critic',
  Finalize: 'finalize',
} as const;
export type Step = (typeof Step)[keyof typeof Step];

/** Nothing worth investigating ends the review right after planning. */
export const afterPlanner = ({ investigationTasks }: PatchGuardState) =>
  investigationTasks.length > 0 ? Step.Explorer : Step.Finalize;

/** Follow-up rounds that only verify a finding go straight to the critic. */
export const afterClassifier = (state: PatchGuardState) => {
  if (openInvestigations(state).length > 0) return Step.Generator;
  return state.generatedFindings.length > 0 ? Step.Critic : Step.Finalize;
};

/** The generator repeats until every task of this round was investigated. */
export const afterGenerator = (state: PatchGuardState) =>
  openInvestigations(state).length > 0 ? Step.Generator : Step.Critic;

/** The critic opens another round by adding tasks. The limit is checked here once more. */
export const afterCritic = (maxIterations: number) => (state: PatchGuardState) =>
  state.iterationCount <= maxIterations && state.investigationTasks.some(({ status }) => status === 'PENDING')
    ? Step.Explorer
    : Step.Finalize;
