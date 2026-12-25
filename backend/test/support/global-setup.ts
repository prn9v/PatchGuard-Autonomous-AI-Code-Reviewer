import { execFileSync } from 'node:child_process';
import { testDatabaseUrl } from './services';

/** Applies the real migrations, so the tests also prove that they work. */
export default function globalSetup(): void {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  });
}
