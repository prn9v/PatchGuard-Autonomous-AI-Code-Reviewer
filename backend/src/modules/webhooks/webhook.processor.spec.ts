import { Logger } from '@nestjs/common';
import { Job, Queue, UnrecoverableError } from 'bullmq';
import type { PrismaService } from '../../prisma/prisma.service';
import { GithubApiError } from '../github/github-api.error';
import type { WebhookHandlerService } from './webhook-handler.service';
import { InvalidPayloadError } from './webhook-payloads';
import type { WebhookJobData } from './webhook-queue.service';
import type { WebhookRecoveryService } from './webhook-recovery.service';
import { WebhookProcessor } from './webhook.processor';

describe('WebhookProcessor', () => {
  const webhookEvent = { findUnique: jest.fn(), update: jest.fn() };
  const handler = { handle: jest.fn() };
  const recovery = { recover: jest.fn() };
  const processor = new WebhookProcessor(
    {} as Queue,
    { webhookEvent } as unknown as PrismaService,
    handler as unknown as WebhookHandlerService,
    recovery as unknown as WebhookRecoveryService,
  );
  const job = (attemptsMade = 0, name = 'process-webhook') =>
    ({ name, data: { eventId: 'e' }, attemptsMade, opts: { attempts: 3 } }) as Job<WebhookJobData>;
  const lastUpdate = () => webhookEvent.update.mock.calls.at(-1)[0].data;

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    webhookEvent.findUnique.mockResolvedValue({ id: 'e', processingStatus: 'QUEUED' });
  });

  it('records success', async () => {
    handler.handle.mockResolvedValue('processed');
    await processor.process(job());
    expect(lastUpdate()).toMatchObject({ processingStatus: 'PROCESSED', lastError: null });
  });

  it('skips an event that is already done', async () => {
    webhookEvent.findUnique.mockResolvedValue({ id: 'e', processingStatus: 'PROCESSED' });
    await processor.process(job());
    expect(handler.handle).not.toHaveBeenCalled();
  });

  it('keeps a temporary failure queued until the last attempt', async () => {
    const error = new GithubApiError('502', 502, true);
    handler.handle.mockRejectedValue(error);
    await expect(processor.process(job(0))).rejects.toBe(error);
    expect(lastUpdate()).toMatchObject({ processingStatus: 'QUEUED', processedAt: null });
    await expect(processor.process(job(2))).rejects.toBe(error);
    expect(lastUpdate()).toMatchObject({ processingStatus: 'FAILED', lastError: '502' });
  });

  it.each([new GithubApiError('404', 404, false), new InvalidPayloadError('number')])(
    'does not retry a permanent failure (%s)',
    async (error) => {
      handler.handle.mockRejectedValue(error);
      await expect(processor.process(job())).rejects.toThrow(UnrecoverableError);
      expect(lastUpdate()).toMatchObject({ processingStatus: 'FAILED' });
    },
  );

  it('runs recovery for the scheduled job', async () => {
    await processor.process(job(0, 'recover-webhooks'));
    expect(recovery.recover).toHaveBeenCalled();
    expect(webhookEvent.findUnique).not.toHaveBeenCalled();
  });
});
