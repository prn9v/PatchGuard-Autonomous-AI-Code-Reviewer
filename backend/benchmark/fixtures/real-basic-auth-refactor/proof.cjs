module.exports = async ({ load, assert }) => {
  const auth = load('index.js');
  const header = (text) => ({ headers: { authorization: `Basic ${Buffer.from(text).toString('base64')}` } });
  assert.deepEqual({ ...auth(header('ada:pa:ss')) }, { name: 'ada', pass: 'pa:ss' });
  assert.equal(auth(header('no-colon')), undefined);
  assert.equal(auth({ headers: { authorization: 'Bearer x' } }), undefined);
  assert.throws(() => auth());
};
