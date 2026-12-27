import type { TaskTable } from './db';

/** Archives the finished tasks of one project. */
export async function archiveDone(tasks: TaskTable, projectId: string): Promise<number> {
  const done = await tasks.findMany({ where: { projectId, status: 'done' } });
  for (const { id } of done) {
    await tasks.updateMany({ where: { id }, data: { archived: true } });
  }
  return done.length;
}
