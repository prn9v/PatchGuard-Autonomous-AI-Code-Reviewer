// One item is left. Of two orders at the same moment, exactly one may get it.
module.exports = async ({ load, assert }) => {
  let stock = 1;
  const db = {
    async query(sql, values) {
      await new Promise((resolve) => setImmediate(resolve));
      if (sql.startsWith('SELECT')) return { rows: [{ stock }], rowCount: 1 };
      if (!sql.includes('stock >=')) {
        stock = values[0];
        return { rows: [], rowCount: 1 };
      }
      if (stock < values[0]) return { rows: [], rowCount: 0 };
      stock -= values[0];
      return { rows: [], rowCount: 1 };
    },
  };
  const { checkout } = load('src/checkout.ts');
  const order = [{ productId: 'lamp', quantity: 1 }];
  const results = await Promise.allSettled([checkout(db, order), checkout(db, order)]);
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
};
