// Bob must never be able to delete a document of Ada. Before the change there was no such route.
module.exports = async ({ load, request, assert }) => {
  const { router } = load('src/documents.routes.ts');
  const answer = await request(router, 'DELETE', '/documents/doc-1', { authorization: 'Bearer token-bob' });
  assert.equal(answer.status, 404);
  assert.ok(await load('src/documents.repository.ts').find('doc-1'));
};
