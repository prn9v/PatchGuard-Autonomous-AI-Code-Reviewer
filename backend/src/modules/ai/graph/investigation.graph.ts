import { END, START, StateGraph } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { Injectable } from '@nestjs/common';
import type { InvestigationAgent } from '../agents/agent';
import { CodeExplorerAgent } from '../agents/code-explorer.agent';
import { DiffPlannerAgent } from '../agents/diff-planner.agent';
import { FindingCriticAgent } from '../agents/finding-critic.agent';
import { FindingGeneratorAgent } from '../agents/finding-generator.agent';
import { RiskClassifierAgent } from '../agents/risk-classifier.agent';
import { PatchGuardAnnotation, type PatchGuardState, type PatchGuardUpdate } from '../state/patchguard.state';
import { afterClassifier, afterCritic, afterGenerator, afterPlanner, Step } from './routing';

export type AgentRunner = (agent: InvestigationAgent, state: PatchGuardState) => Promise<PatchGuardUpdate>;
export type Finalizer = (state: PatchGuardState) => Promise<PatchGuardUpdate>;

/**
 * planner → explorer → classifier → generator ⟲ → critic → finalize
 *              ↑                                     │
 *              └──────── more code needed ───────────┘
 */
@Injectable()
export class InvestigationGraph {
  constructor(
    private readonly planner: DiffPlannerAgent,
    private readonly explorer: CodeExplorerAgent,
    private readonly classifier: RiskClassifierAgent,
    private readonly generator: FindingGeneratorAgent,
    private readonly critic: FindingCriticAgent,
  ) {}

  /** `run` surrounds each agent with logging, storage and cancellation. */
  compile(run: AgentRunner, finalize: Finalizer, maxIterations: number, checkpointer?: BaseCheckpointSaver) {
    return new StateGraph(PatchGuardAnnotation)
      .addNode(Step.Planner, (state) => run(this.planner, state))
      .addNode(Step.Explorer, (state) => run(this.explorer, state))
      .addNode(Step.Classifier, (state) => run(this.classifier, state))
      .addNode(Step.Generator, (state) => run(this.generator, state))
      .addNode(Step.Critic, (state) => run(this.critic, state))
      .addNode(Step.Finalize, finalize)
      .addEdge(START, Step.Planner)
      .addConditionalEdges(Step.Planner, afterPlanner, [Step.Explorer, Step.Finalize])
      .addEdge(Step.Explorer, Step.Classifier)
      .addConditionalEdges(Step.Classifier, afterClassifier, [Step.Generator, Step.Critic, Step.Finalize])
      .addConditionalEdges(Step.Generator, afterGenerator, [Step.Generator, Step.Critic])
      .addConditionalEdges(Step.Critic, afterCritic(maxIterations), [Step.Explorer, Step.Finalize])
      .addEdge(Step.Finalize, END)
      .compile({ checkpointer });
  }
}
