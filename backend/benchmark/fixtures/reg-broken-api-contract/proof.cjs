module.exports = async ({ load, assert }) => {
  assert.equal((await load('src/app.ts').showAllMessages()).length, 5);
};
