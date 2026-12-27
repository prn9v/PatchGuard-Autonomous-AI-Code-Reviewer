// One item is left and two orders arrive together.
module.exports = async ({ load, assert }) => {
  let stock = 1;
  let queue = Promise.resolve();
  const pause = () => new Promise((resolve) => setImmediate(resolve));
  const db = {
    async query(sql, values) {
      await pause();
      if (sql.startsWith('SELECT')) return { rows: [{ stock }], rowCount: 1 };
      if (sql.includes('stock >=') && stock < values[0]) return { rows: [], rowCount: 0 };
      stock -= values[0];
      return { rows: [], rowCount: 1 };
    },
    // The row lock makes transactions wait for each other.
    transaction(work) {
      const run = queue.then(() => work(db));
      queue = run.then(() => undefined);
      return run;
    },
  };
  const { reserve } = load('src/stock.ts');
  const results = await Promise.all([reserve(db, 'lamp', 1), reserve(db, 'lamp', 1)]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(stock, 0);
};
