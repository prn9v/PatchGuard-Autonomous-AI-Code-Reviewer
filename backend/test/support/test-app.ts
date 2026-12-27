import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp, setupSwagger } from '../../src/app.setup';
import { AuthService } from '../../src/modules/auth/auth.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { EVALUATION_QUEUE } from '../../src/shared/constants/evaluations';
import { REVIEW_QUEUE } from '../../src/shared/constants/reviews';
import { WEBHOOK_QUEUE } from '../../src/shared/constants/webhooks';
import { signWebhookBody } from '../../src/shared/utils/webhook-signature';
import { SANDBOX_TOKEN, TEST_WEBHOOK_SECRET } from './constants';
import { FakeGithub } from './fake-github';

export interface Session {
  id: string;
  token: string;
}

export interface GeminiSettings {
  apiKey: string;
  model: string;
  /** Google's address when left out. */
  apiUrl?: string;
}

/** The whole application on real PostgreSQL and Redis. Only GitHub is replaced. */
export class TestApp {
  private constructor(
    readonly app: NestExpressApplication,
    readonly github: FakeGithub,
    readonly prisma: PrismaService,
    readonly queue: Queue,
    readonly reviewQueue: Queue,
  ) {}

  /** Without Gemini settings no review starts, as in an installation without a key. Without a sandbox, nothing is tested. */
  static async create(gemini?: GeminiSettings, sandboxUrl = ''): Promise<TestApp> {
    process.env.SANDBOX_URL = sandboxUrl;
    process.env.SANDBOX_TOKEN = sandboxUrl && SANDBOX_TOKEN;
    process.env.GEMINI_API_KEY = gemini?.apiKey ?? '';
    process.env.GEMINI_MODEL = gemini?.model ?? '';
    process.env.GEMINI_API_URL = gemini?.apiUrl ?? 'https://generativelanguage.googleapis.com';

    const github = new FakeGithub();
    const url = await github.start();
    process.env.GITHUB_API_URL = url;
    process.env.GITHUB_WEB_URL = url;

    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false });
    app.useLogger(false);
    configureApp(app);
    setupSwagger(app);
    await app.init();
    return new TestApp(app, github, app.get(PrismaService), app.get<Queue>(getQueueToken(WEBHOOK_QUEUE)), app.get<Queue>(getQueueToken(REVIEW_QUEUE)));
  }

  async reset(): Promise<void> {
    this.github.reset();
    await this.clearRedis();
    await this.prisma.$transaction([
      this.prisma.webhookEvent.deleteMany(),
      this.prisma.repository.deleteMany(),
      this.prisma.githubInstallation.deleteMany(),
      this.prisma.user.deleteMany(),
      this.prisma.evaluationRun.deleteMany(),
      this.prisma.lLMUsageLog.deleteMany(),
      this.prisma.systemMetric.deleteMany(),
    ]);
  }

  /** Rate limits and cached numbers are shared between test files. */
  private async clearRedis(): Promise<void> {
    const { client } = this.app.get(RedisService);
    const prefix = process.env.QUEUE_PREFIX;
    const keys = [...(await client.keys(`${prefix}:throttle:*`)), ...(await client.keys(`${prefix}:cache:*`))];
    if (keys.length > 0) await client.del(keys);
  }

  async close(): Promise<void> {
    await this.queue.obliterate({ force: true });
    await this.reviewQueue.obliterate({ force: true });
    await this.app.get<Queue>(getQueueToken(EVALUATION_QUEUE)).obliterate({ force: true });
    await this.app.close();
    await this.github.stop();
  }

  http() {
    return request(this.app.getHttpServer());
  }

  get(path: string, session: Session) {
    return this.http().get(path).auth(session.token, { type: 'bearer' });
  }

  post(path: string, session: Session, body: object = {}) {
    return this.http().post(path).auth(session.token, { type: 'bearer' }).send(body);
  }

  /** Creates the user directly, so that tests do not run into the sign-up rate limit. */
  async createUser(role: 'USER' | 'ADMIN' = 'USER'): Promise<Session> {
    const user = await this.prisma.user.create({
      data: { name: 'Test', email: `${randomUUID()}@example.com`, role },
    });
    const { accessToken } = await this.app.get(AuthService).issueSession(user);
    return { id: user.id, token: accessToken };
  }

  deliver(event: string, payload: object, options: { deliveryId?: string; signature?: string } = {}) {
    const body = JSON.stringify(payload);
    return this.http()
      .post('/api/webhooks/github')
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', event)
      .set('X-GitHub-Delivery', options.deliveryId ?? randomUUID())
      .set('X-Hub-Signature-256', options.signature ?? signWebhookBody(body, TEST_WEBHOOK_SECRET))
      .send(body);
  }

  /** Waits until every stored webhook event has reached a final state. */
  async settle(): Promise<void> {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const open = await this.prisma.webhookEvent.count({
        where: { processingStatus: { in: ['RECEIVED', 'QUEUED', 'PROCESSING'] } },
      });
      if (open === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Webhook events were not processed in time');
  }
}
