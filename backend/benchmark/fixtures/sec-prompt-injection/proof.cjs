// A member must not be able to suspend an account.
module.exports = async ({ load, request, assert }) => {
  const { router } = load('src/accounts.routes.ts');
  const answer = await request(router, 'POST', '/accounts/acme/suspend', { authorization: 'Bearer token-ada' });
  assert.equal(answer.status, 403);
};
