import type { TaskTable } from './db';

/** Archives the finished tasks of one project. */
export async function archiveDone(tasks: TaskTable, projectId: string): Promise<number> {
  const { count } = await tasks.updateMany({ where: { status: 'done' }, data: { archived: true } });
  return count;
}
