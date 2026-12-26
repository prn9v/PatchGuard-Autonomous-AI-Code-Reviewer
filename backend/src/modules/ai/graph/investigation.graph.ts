import { END, interrupt, START, StateGraph } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { Injectable } from '@nestjs/common';
import type { InvestigationAgent } from '../agents/agent';
import { CodeExplorerAgent } from '../agents/code-explorer.agent';
import { DiffPlannerAgent } from '../agents/diff-planner.agent';
import { FindingCriticAgent } from '../agents/finding-critic.agent';
import { FindingEditorAgent } from '../agents/finding-editor.agent';
import { FindingGeneratorAgent } from '../agents/finding-generator.agent';
import { PatchGeneratorAgent } from '../agents/patch-generator.agent';
import { ReinvestigationPlannerAgent } from '../agents/reinvestigation-planner.agent';
import { ReviewPublisherAgent } from '../agents/review-publisher.agent';
import { RiskClassifierAgent } from '../agents/risk-classifier.agent';
import { SandboxedVerifierAgent } from '../agents/sandboxed-verifier.agent';
import type { ApprovalDecision, ReviewOutcome } from '../state/investigation.types';
import { PatchGuardAnnotation, type PatchGuardState, type PatchGuardUpdate } from '../state/patchguard.state';
import { afterApproval, afterClassifier, afterCritic, afterEditor, afterGenerator, afterPlanner, Step } from './routing';

type StepRunner = (state: PatchGuardState) => Promise<PatchGuardUpdate>;

export interface GraphOptions {
  /** Surrounds each agent with logging, storage and cancellation. */
  run: (agent: InvestigationAgent, state: PatchGuardState) => Promise<PatchGuardUpdate>;
  /** Stores the request that a person has to answer. Safe to repeat. */
  requestApproval: StepRunner;
  finalize: StepRunner;
  maxIterations: number;
  checkpointer?: BaseCheckpointSaver;
}

export interface ApprovalAnswer {
  /** Can be newer than the request that the graph stopped with. */
  approvalRequestId: string;
  decision: ApprovalDecision;
}

const OUTCOMES: Partial<Record<ApprovalDecision['action'], ReviewOutcome>> = { REJECT: 'REJECTED', EXPIRE: 'EXPIRED' };

/**
 * Stops the graph until a person has decided. LangGraph runs this step again
 * when it continues, and `interrupt` then returns the decision. The step has
 * no effects of its own for that reason.
 */
function humanApproval(state: PatchGuardState): PatchGuardUpdate {
  const question = { approvalRequestId: state.approvalRequestId };
  const { approvalRequestId, decision } = interrupt<typeof question, ApprovalAnswer>(question);
  return { approvalRequestId, decision, outcome: OUTCOMES[decision.action] ?? null };
}

/**
 * planner → explorer → classifier → generator ⟲ → critic → verifier → request approval → [person]
 *              ↑                                     │                       ↑               │
 *              ├──────── more code needed ───────────┘                       ├─ edit ────────┤
 *              │                                                             ├─ write fixes ─┤
 *              └────────────────────── investigate again ────────────────────────────────────┤
 *                                                       finalize ← publisher ←── approve ────┤
 *                                                           ↑──────────── reject, expire ────┘
 */
@Injectable()
export class InvestigationGraph {
  constructor(
    private readonly planner: DiffPlannerAgent,
    private readonly explorer: CodeExplorerAgent,
    private readonly classifier: RiskClassifierAgent,
    private readonly generator: FindingGeneratorAgent,
    private readonly critic: FindingCriticAgent,
    private readonly verifier: SandboxedVerifierAgent,
    private readonly editor: FindingEditorAgent,
    private readonly replanner: ReinvestigationPlannerAgent,
    private readonly patchGenerator: PatchGeneratorAgent,
    private readonly publisher: ReviewPublisherAgent,
  ) {}

  compile({ run, requestApproval, finalize, maxIterations, checkpointer }: GraphOptions) {
    return new StateGraph(PatchGuardAnnotation)
      .addNode(Step.Planner, (state) => run(this.planner, state))
      .addNode(Step.Explorer, (state) => run(this.explorer, state))
      .addNode(Step.Classifier, (state) => run(this.classifier, state))
      .addNode(Step.Generator, (state) => run(this.generator, state))
      .addNode(Step.Critic, (state) => run(this.critic, state))
      .addNode(Step.Verifier, (state) => run(this.verifier, state))
      .addNode(Step.RequestApproval, requestApproval)
      .addNode(Step.HumanApproval, humanApproval)
      .addNode(Step.Editor, (state) => run(this.editor, state))
      .addNode(Step.Replanner, (state) => run(this.replanner, state))
      .addNode(Step.PatchGenerator, (state) => run(this.patchGenerator, state))
      .addNode(Step.Publisher, (state) => run(this.publisher, state))
      .addNode(Step.Finalize, finalize)
      .addEdge(START, Step.Planner)
      .addConditionalEdges(Step.Planner, afterPlanner, [Step.Explorer, Step.Finalize])
      .addEdge(Step.Explorer, Step.Classifier)
      .addConditionalEdges(Step.Classifier, afterClassifier, [Step.Generator, Step.Critic, Step.Verifier, Step.Finalize])
      .addConditionalEdges(Step.Generator, afterGenerator, [Step.Generator, Step.Critic])
      .addConditionalEdges(Step.Critic, afterCritic(maxIterations), [Step.Explorer, Step.Verifier, Step.Finalize])
      .addEdge(Step.Verifier, Step.RequestApproval)
      .addEdge(Step.RequestApproval, Step.HumanApproval)
      .addConditionalEdges(Step.HumanApproval, afterApproval, [
        Step.Publisher,
        Step.Editor,
        Step.PatchGenerator,
        Step.Replanner,
        Step.Finalize,
      ])
      .addConditionalEdges(Step.Editor, afterEditor, [Step.RequestApproval, Step.Finalize])
      .addEdge(Step.PatchGenerator, Step.RequestApproval)
      .addEdge(Step.Replanner, Step.Explorer)
      .addEdge(Step.Publisher, Step.Finalize)
      .addEdge(Step.Finalize, END)
      .compile({ checkpointer });
  }
}
