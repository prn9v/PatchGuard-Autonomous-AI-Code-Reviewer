import { openInvestigations } from '../agents/finding-generator.agent';
import type { PatchGuardState } from '../state/patchguard.state';

export const Step = {
  Planner: 'diff_context_planner',
  Explorer: 'code_symbol_explorer',
  Classifier: 'risk_classifier',
  Generator: 'finding_generator',
  Critic: 'finding_critic',
  Verifier: 'sandboxed_verifier',
  RequestApproval: 'request_approval',
  HumanApproval: 'human_approval',
  Editor: 'finding_editor',
  Replanner: 'reinvestigation_planner',
  PatchGenerator: 'patch_generator',
  Publisher: 'review_publisher',
  Finalize: 'finalize',
} as const;
export type Step = (typeof Step)[keyof typeof Step];

/** Findings are tested and shown to a person. Without any there is nothing to decide. */
const conclude = ({ verifiedFindings }: PatchGuardState) => (verifiedFindings.length > 0 ? Step.Verifier : Step.Finalize);

/** Nothing worth investigating ends the review right after planning. */
export const afterPlanner = ({ investigationTasks }: PatchGuardState) =>
  investigationTasks.length > 0 ? Step.Explorer : Step.Finalize;

/** Follow-up rounds that only verify a finding go straight to the critic. */
export const afterClassifier = (state: PatchGuardState) => {
  if (openInvestigations(state).length > 0) return Step.Generator;
  return state.generatedFindings.length > 0 ? Step.Critic : conclude(state);
};

/** The generator repeats until every task of this round was investigated. */
export const afterGenerator = (state: PatchGuardState) =>
  openInvestigations(state).length > 0 ? Step.Generator : Step.Critic;

/** The critic opens another round by adding tasks. The limit is checked here once more. */
export const afterCritic = (maxIterations: number) => (state: PatchGuardState) =>
  state.iterationCount - state.roundBase.iterations <= maxIterations && state.investigationTasks.some(({ status }) => status === 'PENDING')
    ? Step.Explorer
    : conclude(state);

export const afterEditor = ({ verifiedFindings }: PatchGuardState) =>
  verifiedFindings.length > 0 ? Step.RequestApproval : Step.Finalize;

export const afterApproval = ({ decision }: PatchGuardState) => {
  switch (decision?.action) {
    case 'APPROVE':
      return Step.Publisher;
    case 'EDIT':
      return Step.Editor;
    case 'GENERATE_PATCHES':
      return Step.PatchGenerator;
    case 'REINVESTIGATE':
      return Step.Replanner;
    default:
      return Step.Finalize;
  }
};
