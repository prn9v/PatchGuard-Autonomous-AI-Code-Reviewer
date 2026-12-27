module.exports = async ({ load, request, assert }) => {
  const { router } = load('src/invoices.routes.ts');
  for (const path of ['/invoices', '/invoices/inv-1']) {
    assert.equal((await request(router, 'GET', path)).status, 401);
    assert.equal((await request(router, 'GET', path, { authorization: 'Bearer token-ada' })).status, 200);
  }
};
