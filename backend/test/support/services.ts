import 'dotenv/config';

/** The tests empty this database, so its name has to say that it is for tests. */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Set TEST_DATABASE_URL to run the integration tests');
  if (!/test/i.test(new URL(url).pathname)) {
    throw new Error('The database name in TEST_DATABASE_URL must contain "test"');
  }
  return url;
}

export function testRedisUrl(): string {
  const url = process.env.TEST_REDIS_URL;
  if (!url) throw new Error('Set TEST_REDIS_URL to run the integration tests');
  return url;
}
