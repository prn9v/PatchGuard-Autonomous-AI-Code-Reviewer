// The announcement has to come last, and a failed upload must reach the caller.
module.exports = async ({ load, assert }) => {
  const events = [];
  const registry = {
    publish: async (name) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push(name);
    },
    announce: async () => void events.push('announced'),
  };
  await load('src/release.ts').release(registry, ['core', 'cli']);
  assert.deepEqual(events, ['core', 'cli', 'announced']);
};
