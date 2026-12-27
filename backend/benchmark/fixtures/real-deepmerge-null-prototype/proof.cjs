// Objects without a prototype have no methods of their own, but they can have symbols.
module.exports = async ({ load, assert }) => {
  const merge = load('index.js', { 'is-mergeable-object': (value) => Boolean(value) && typeof value === 'object' });
  const symbol = Symbol('id');
  const source = Object.assign(Object.create(null), { a: 1, [symbol]: 2 });
  assert.equal(merge({}, source)[symbol], 2);
};
