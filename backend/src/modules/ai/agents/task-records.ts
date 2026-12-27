import type { Prisma } from '@prisma/client';
import type { FindingState, InvestigationTaskState } from '../state/investigation.types';

/** Replaces the tasks of one iteration. */
export async function saveTasks(
  tx: Prisma.TransactionClient,
  reviewRunId: string,
  iteration: number,
  tasks: InvestigationTaskState[],
): Promise<void> {
  await tx.investigationTask.deleteMany({ where: { reviewRunId, iteration } });
  await tx.investigationTask.createMany({
    data: tasks.map((task) => ({
      id: task.id,
      reviewRunId,
      taskDescription: task.hypothesis,
      reason: task.reason,
      filePath: task.filePath,
      symbol: task.symbol,
      riskCategory: task.riskCategory,
      priority: task.priority,
      status: task.status,
      iteration,
    })),
  });
}

export async function updateTasks(tx: Prisma.TransactionClient, tasks: InvestigationTaskState[]): Promise<void> {
  for (const { id, status, riskCategory, priority } of tasks) {
    await tx.investigationTask.updateMany({ where: { id }, data: { status, riskCategory, priority } });
  }
}

const toRecord = ({ findingId, evidence, ...finding }: FindingState, reviewRunId: string) => ({
  ...finding,
  id: findingId,
  reviewRunId,
  evidence: evidence as unknown as Prisma.InputJsonValue,
});

/** Replaces the findings of the given tasks. */
export async function saveFindings(
  tx: Prisma.TransactionClient,
  reviewRunId: string,
  taskIds: string[],
  findings: FindingState[],
): Promise<void> {
  await tx.finding.deleteMany({ where: { reviewRunId, taskId: { in: taskIds } } });
  await tx.finding.createMany({ data: findings.map((finding) => toRecord(finding, reviewRunId)) });
}

export async function updateFindings(tx: Prisma.TransactionClient, reviewRunId: string, findings: FindingState[]) {
  for (const finding of findings) {
    const { id, ...data } = toRecord(finding, reviewRunId);
    await tx.finding.updateMany({ where: { id }, data });
  }
}
