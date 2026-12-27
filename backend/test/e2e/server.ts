import 'reflect-metadata';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import Redis from 'ioredis';
import '../support/env';
import { addRepository, addReview } from '../support/analytics-data';
import { SANDBOX_TOKEN } from '../support/constants';
import { FakeGemini } from '../support/fake-gemini';
import { FakeGithub } from '../support/fake-github';
import { FakeSandbox, nodeProject, sandboxTest, testStep } from '../support/fake-sandbox';
import { addReviewablePullRequest, installation, INSTALLATION_ID, pullRequest, repository, sha } from '../support/fixtures';
import globalSetup from '../support/global-setup';
import { SERVICE } from '../support/payment-repo';

/**
 * The built API for the browser tests in frontend/e2e, on real PostgreSQL and Redis.
 * GitHub, Gemini and the sandbox are local servers. Empties the test database first.
 */
const API_PORT = process.env.E2E_API_PORT ?? '4700';
const GITHUB_PORT = Number(process.env.E2E_GITHUB_PORT ?? 4710);
const FRONTEND_URL = process.env.E2E_FRONTEND_URL ?? 'http://localhost:3700';
const QUEUE_PREFIX = 'patchguard-e2e';
const DAY_MS = 86_400_000;

export const ADMIN = { email: 'admin@example.com', password: 'end-to-end-admin' };

async function clearRedis(): Promise<void> {
  const redis = new Redis(process.env.REDIS_URL!);
  const keys = await redis.keys(`${QUEUE_PREFIX}:*`);
  if (keys.length > 0) await redis.del(keys);
  await redis.quit();
}

/** An admin, and four weeks of finished reviews for the charts. */
async function seedDatabase(): Promise<void> {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  await prisma.$transaction([
    prisma.webhookEvent.deleteMany(),
    prisma.repository.deleteMany(),
    prisma.githubInstallation.deleteMany(),
    prisma.user.deleteMany(),
    prisma.evaluationRun.deleteMany(),
    prisma.lLMUsageLog.deleteMany(),
    prisma.systemMetric.deleteMany(),
  ]);
  await prisma.user.create({ data: { name: 'Admin', email: ADMIN.email, role: 'ADMIN', passwordHash: await argon2.hash(ADMIN.password) } });
  const shop = await addRepository(prisma, 'acme/shop');
  for (let index = 0; index < 28; index += 1) {
    if (index % 7 === 5) continue;
    const swing = (index * 37) % 11;
    await addReview(prisma, shop.id, {
      startedAt: new Date(Date.now() - (27 - index) * DAY_MS - 3_600_000),
      duration: 60_000 + swing * 9_000,
      status: index === 9 ? 'FAILED' : 'COMPLETED',
      findings: [
        ...(swing > 3 ? [{ category: 'MISSING_AUTHORIZATION' as const, severity: 'CRITICAL' as const, verified: swing > 6 }] : []),
        ...(swing % 2 ? [{ category: 'LOGIC_BUG' as const }] : []),
        ...(swing % 3 === 0 ? [{ category: 'RACE_CONDITION' as const, rejectionReason: 'EVIDENCE_NOT_FOUND' }] : []),
      ],
      calls: [
        { agentName: 'Diff & Context Planner', inputTokens: 4_000 + swing * 200, outputTokens: 700, estimatedCost: 0.005_6 },
        { agentName: 'AI Finding Generator', inputTokens: 22_000 + swing * 1_500, outputTokens: 3_000 + swing * 90, estimatedCost: 0.028 + swing * 0.001 },
        { agentName: 'Finding Critic', inputTokens: 9_000 + swing * 300, outputTokens: 1_100, estimatedCost: 0.010_9 },
      ],
      steps: [
        { agentName: 'Diff & Context Planner', executionTime: 6_000 + swing * 200 },
        { agentName: 'AI Finding Generator', executionTime: 21_000 + swing * 900, status: index === 9 ? 'FAILED' : 'SUCCEEDED' },
        { agentName: 'Finding Critic', executionTime: 9_500 + swing * 300 },
      ],
      sandbox: { status: index === 16 ? 'EXECUTION_FAILED' : 'COMPLETED', duration: 14_000 + swing * 800 },
    });
  }
  await prisma.$disconnect();
}

/** One installation with two repositories. "octo-dev" can read and write one of them. */
function seedGithub(github: FakeGithub): void {
  const payments = repository(82, 'payments');
  github.installations.set(INSTALLATION_ID, installation);
  github.repositories.set(INSTALLATION_ID, [payments, repository(83, 'secret')]);
  github.people.set('octo-dev', { id: 7, login: 'octo-dev', repositoryIds: [payments.id] });
  github.permissions.set('octo-dev', 'write');
  addReviewablePullRequest(github, pullRequest(payments, 7, { title: 'Simplify <img src=x onerror=alert(1)> payments' }));
}

async function main(): Promise<void> {
  globalSetup();
  await Promise.all([clearRedis(), seedDatabase()]);

  const github = new FakeGithub();
  const gemini = new FakeGemini();
  const sandbox = new FakeSandbox();
  seedGithub(github);
  const failing = sandboxTest({ status: 'FAILED', message: `Error: charged twice\n    at PaymentService.processPayment (/work/src/${SERVICE}:9:11)` });
  sandbox.answer = ({ commitSha }) => ({ projects: [nodeProject(testStep([commitSha === sha('0') ? sandboxTest() : failing]))] });
  const [githubUrl, geminiUrl, sandboxUrl] = await Promise.all([github.start(GITHUB_PORT), gemini.start(), sandbox.start()]);

  const api = spawn(process.execPath, [resolve('dist/main.js')], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: API_PORT,
      FRONTEND_URL,
      QUEUE_PREFIX,
      GITHUB_API_URL: githubUrl,
      GITHUB_WEB_URL: githubUrl,
      GEMINI_API_KEY: 'end-to-end-key',
      GEMINI_MODEL: 'gemini-test',
      GEMINI_API_URL: geminiUrl,
      GEMINI_INPUT_PRICE: '0.75',
      GEMINI_OUTPUT_PRICE: '3.75',
      SANDBOX_URL: sandboxUrl,
      SANDBOX_TOKEN,
    },
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => api.kill('SIGTERM'));
  api.once('exit', (code) => process.exit(code ?? 0));
}

void main();
