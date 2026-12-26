import { generateKeyPairSync } from 'node:crypto';
import { TEST_WEBHOOK_SECRET } from './constants';
import { testDatabaseUrl, testRedisUrl } from './services';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

// GITHUB_API_URL and GITHUB_WEB_URL are set by the test once its fake server has a port.
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: testDatabaseUrl(),
  REDIS_URL: testRedisUrl(),
  QUEUE_PREFIX: 'patchguard-test',
  JWT_SECRET: 'integration-test-secret-integration-test',
  TRUST_PROXY_HOPS: '1',
  FRONTEND_URL: 'http://localhost:3000',
  GITHUB_APP_ID: '1234',
  GITHUB_APP_SLUG: 'patchguard-test',
  GITHUB_APP_CLIENT_ID: 'Iv1.test',
  GITHUB_APP_CLIENT_SECRET: 'client-secret',
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
  GITHUB_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
  // Set by the tests that use a sandbox.
  SANDBOX_URL: '',
  // Tests start the import themselves.
  GITHUB_IMPORT_INTERVAL_MINUTES: '0',
});
