import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AppConfig } from '../../config/configuration';
import type { PrismaService } from '../../prisma/prisma.service';
import { signWebhookBody } from '../../shared/utils/webhook-signature';
import type { WebhookQueueService } from './webhook-queue.service';
import { WebhooksService } from './webhooks.service';

const secret = 'a-webhook-secret';

describe('WebhooksService', () => {
  const webhookEvent = {
    create: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const queue = { enqueue: jest.fn() };
  const create = (webhookSecret: string | undefined = secret) =>
    new WebhooksService(
      { github: { webhookSecret } } as AppConfig,
      { webhookEvent } as unknown as PrismaService,
      queue as unknown as WebhookQueueService,
    );
  const delivery = (payload: unknown = { action: 'opened' }, overrides: object = {}) => {
    const body = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload));
    return {
      body,
      signature: signWebhookBody(body, secret),
      deliveryId: 'delivery-1',
      eventType: 'pull_request',
      ...overrides,
    };
  };
  const duplicate = new Prisma.PrismaClientKnownRequestError('x', {
    code: 'P2002',
    clientVersion: '7',
  });

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    webhookEvent.create.mockResolvedValue({ id: 'event-1' });
  });

  it('stores the event before it queues it', async () => {
    await expect(create().receive(delivery())).resolves.toEqual({ result: 'accepted' });
    expect(queue.enqueue).toHaveBeenCalledWith('event-1');
    expect(webhookEvent.create.mock.invocationCallOrder[0]).toBeLessThan(
      queue.enqueue.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it.each([
    ['a wrong signature', { signature: `sha256=${'0'.repeat(64)}` }, 401],
    ['no signature', { signature: undefined }, 401],
    ['a body that was already parsed', { body: { action: 'opened' } }, 401],
    ['no delivery id', { deliveryId: undefined }, 400],
    ['no event type', { eventType: undefined }, 400],
  ])('rejects %s', async (_name, overrides, status) => {
    await expect(create().receive(delivery(undefined, overrides))).rejects.toMatchObject({ status });
    expect(webhookEvent.create).not.toHaveBeenCalled();
  });

  it('rejects signed bodies that are not JSON objects', async () => {
    await expect(create().receive(delivery('payload=%7B%7D'))).rejects.toMatchObject({ status: 400 });
    await expect(create().receive(delivery('[]'))).rejects.toMatchObject({ status: 400 });
  });

  it('answers 503 while no webhook secret is configured', async () => {
    const service = new WebhooksService(
      { github: {} } as AppConfig,
      { webhookEvent } as unknown as PrismaService,
      queue as unknown as WebhookQueueService,
    );
    await expect(service.receive(delivery())).rejects.toMatchObject({ status: 503 });
  });

  it.each([
    ['pull_request', 'labeled'],
    ['issues', 'opened'],
    ['constructor', 'name'],
  ])('ignores %s.%s', async (eventType, action) => {
    await expect(create().receive(delivery({ action }, { eventType }))).resolves.toEqual({
      result: 'ignored',
    });
    expect(webhookEvent.create).not.toHaveBeenCalled();
  });

  it('does not queue a duplicate delivery', async () => {
    webhookEvent.create.mockRejectedValue(duplicate);
    webhookEvent.findUniqueOrThrow.mockResolvedValue({ id: 'event-1', processingStatus: 'PROCESSED' });
    await expect(create().receive(delivery())).resolves.toEqual({ result: 'duplicate' });
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('accepts the delivery when Redis is down, because recovery queues it later', async () => {
    queue.enqueue.mockRejectedValue(new Error('timed out'));
    await expect(create().receive(delivery())).resolves.toEqual({ result: 'accepted' });
    expect(webhookEvent.updateMany).not.toHaveBeenCalled();
  });
});
