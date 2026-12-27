module.exports = async ({ load, assert }) => {
  const forwarded = load('index.js');
  const addresses = (header) => forwarded({ headers: header === undefined ? {} : { 'x-forwarded-for': header }, connection: { remoteAddress: '127.0.0.1' } });
  assert.deepEqual(addresses(undefined), ['127.0.0.1']);
  assert.deepEqual(addresses('10.0.0.2, 10.0.0.1'), ['127.0.0.1', '10.0.0.1', '10.0.0.2']);
  assert.deepEqual(addresses('10.0.0.2 ,  , 10.0.0.1'), ['127.0.0.1', '10.0.0.1', '10.0.0.2']);
};
