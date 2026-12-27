// Credentials sent over https must not be repeated over plain http to the same host (CVE-2022-0536).
module.exports = async ({ load, assert }) => {
  const seen = [];
  const { EventEmitter } = require('node:events');
  const fake = (scheme) => ({
    request(options, respond) {
      const request = new EventEmitter();
      Object.assign(request, { end() {}, abort() {}, write() {}, setHeader() {}, removeHeader() {}, flushHeaders() {} });
      seen.push({ scheme, headers: { ...options.headers } });
      setImmediate(() => {
        const response = new EventEmitter();
        Object.assign(response, { statusCode: scheme === 'https' ? 302 : 200, headers: { location: 'http://example.com/next' }, destroy() {} });
        respond(response);
      });
      return request;
    },
  });
  const { https } = load('index.js').wrap({ http: fake('http'), https: fake('https') });
  await new Promise((resolve, reject) => {
    const request = https.request({ protocol: 'https:', hostname: 'example.com', host: 'example.com', path: '/', headers: { Authorization: 'Bearer secret' } }, resolve);
    request.on('error', reject);
    request.end();
  });
  assert.equal(seen.length, 2);
  assert.equal(seen[1].headers.Authorization, undefined);
};
