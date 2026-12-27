// Credentials must not appear in the answer.
module.exports = async ({ load, request, assert }) => {
  const { router } = load('src/members.routes.ts');
  const { body } = await request(router, 'GET', '/members/ada');
  assert.doesNotMatch(body, /argon2|r-123/);
};
