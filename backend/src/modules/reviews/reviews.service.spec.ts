import type { Prisma, PullRequest } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { ReviewsService } from './reviews.service';

describe('ReviewsService.reconcile', () => {
  const tx = {
    reviewRun: { updateMany: jest.fn(), upsert: jest.fn(), update: jest.fn() },
    pullRequest: { update: jest.fn() },
    approvalRequest: { updateMany: jest.fn() },
  };
  const reconcile = (pullRequest: Partial<PullRequest>) =>
    new ReviewsService({} as PrismaService).reconcile(
      tx as unknown as Prisma.TransactionClient,
      { id: 'pr', commitSha: 'head', status: 'OPEN', currentReviewRunId: null, ...pullRequest } as PullRequest,
    );

  beforeEach(() => {
    jest.resetAllMocks();
    tx.reviewRun.upsert.mockResolvedValue({ id: 'run', status: 'PENDING' });
  });

  it('cancels only older commits while the pull request is open', async () => {
    await expect(reconcile({})).resolves.toBe('run');
    expect(tx.reviewRun.updateMany.mock.calls[0][0].where.commitSha).toEqual({ not: 'head' });
    expect(tx.pullRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { currentReviewRunId: 'run' } }),
    );
  });

  it('cancels everything and creates nothing once it is closed', async () => {
    await reconcile({ status: 'MERGED' });
    expect(tx.reviewRun.updateMany.mock.calls[0][0].where).not.toHaveProperty('commitSha');
    expect(tx.reviewRun.upsert).not.toHaveBeenCalled();
  });

  it('brings back a run that a webhook cancelled, but not one that a person cancelled', async () => {
    tx.reviewRun.upsert.mockResolvedValue({ id: 'run', status: 'CANCELLED', cancelledByUser: true });
    await expect(reconcile({ currentReviewRunId: 'run' })).resolves.toBeNull();
    expect(tx.reviewRun.update).not.toHaveBeenCalled();
    tx.reviewRun.upsert.mockResolvedValue({ id: 'run', status: 'CANCELLED', cancelledByUser: false });
    await expect(reconcile({ currentReviewRunId: 'run' })).resolves.toBe('run');
    expect(tx.reviewRun.update).toHaveBeenCalled();
  });

  it('leaves a completed review of the same commit alone', async () => {
    tx.reviewRun.upsert.mockResolvedValue({ id: 'run', status: 'COMPLETED' });
    await reconcile({ currentReviewRunId: 'run' });
    expect(tx.reviewRun.update).not.toHaveBeenCalled();
    expect(tx.pullRequest.update).not.toHaveBeenCalled();
  });
});
