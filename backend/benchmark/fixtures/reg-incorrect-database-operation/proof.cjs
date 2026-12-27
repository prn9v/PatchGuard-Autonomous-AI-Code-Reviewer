// Only tasks of the given project may change.
module.exports = async ({ load, assert }) => {
  const { TaskTable } = load('src/db.ts');
  const tasks = new TaskTable([
    { id: 1, projectId: 'a', status: 'done', archived: false },
    { id: 2, projectId: 'b', status: 'done', archived: false },
  ]);
  await load('src/archive.service.ts').archiveDone(tasks, 'a');
  assert.deepEqual(tasks.rows.map(({ archived }) => archived), [true, false]);
};
