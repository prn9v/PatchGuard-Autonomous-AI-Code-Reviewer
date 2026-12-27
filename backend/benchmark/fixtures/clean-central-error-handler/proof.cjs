module.exports = async ({ load, request, assert }) => {
  const { createRouter } = load('src/orders.routes.js');
  const router = createRouter({ find: async () => { throw new Error('down'); } });
  const { status, body } = await request(router, 'GET', '/orders/1');
  assert.equal(status, 500);
  assert.match(body, /Something went wrong/);
};
