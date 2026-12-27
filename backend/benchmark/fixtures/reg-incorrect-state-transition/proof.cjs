// A parcel that has left the warehouse cannot be cancelled.
module.exports = async ({ load, assert }) => {
  const { move } = load('src/order.service.ts');
  assert.throws(() => move({ id: 'o-1', status: 'shipped' }, 'cancelled'));
};
