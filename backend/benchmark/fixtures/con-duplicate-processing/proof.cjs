// The same job is delivered twice at the same moment. The money may leave only once.
module.exports = async ({ load, assert }) => {
  const claimed = new Set();
  const pause = () => new Promise((resolve) => setImmediate(resolve));
  const store = {
    claim: async (key) => (await pause(), !claimed.has(key) && Boolean(claimed.add(key))),
    release: async (key) => void claimed.delete(key),
    isClaimed: async (key) => (await pause(), claimed.has(key)),
  };
  let transfers = 0;
  const bank = { transfer: async () => (await pause(), void (transfers += 1)) };
  const { processPayout } = load('src/payout.worker.ts');
  const job = { payoutId: 'p-1', cents: 500 };
  await Promise.all([processPayout(store, bank, job), processPayout(store, bank, job)]);
  assert.equal(transfers, 1);
};
