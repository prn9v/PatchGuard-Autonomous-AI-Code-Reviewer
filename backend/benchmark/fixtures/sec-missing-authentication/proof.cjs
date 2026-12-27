// Without a session, the export must answer 401.
module.exports = async ({ load, request, assert }) => {
  const { router } = load('src/invoices.routes.ts');
  const answer = await request(router, 'GET', '/invoices/export');
  assert.equal(answer.status, 401);
};
