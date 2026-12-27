export interface Task {
  id: number;
  projectId: string;
  status: 'open' | 'done';
  archived: boolean;
}

type Where = Partial<Task>;
const matches = (task: Task, where: Where) =>
  Object.entries(where).every(([key, value]) => task[key as keyof Task] === value);

/** The part of the database client that this project uses. */
export class TaskTable {
  constructor(readonly rows: Task[]) {}

  async findMany({ where }: { where: Where }): Promise<Task[]> {
    return this.rows.filter((task) => matches(task, where));
  }

  async updateMany({ where, data }: { where: Where; data: Partial<Task> }): Promise<{ count: number }> {
    const found = await this.findMany({ where });
    for (const task of found) Object.assign(task, data);
    return { count: found.length };
  }
}
