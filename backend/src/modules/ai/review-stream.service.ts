import { Injectable, type MessageEvent } from '@nestjs/common';
import { ReviewRunStatus } from '@prisma/client';
import { concatMap, from, interval, map, merge, Observable, startWith, takeUntil, takeWhile, throttleTime } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { HistoryEntryDto } from './dto/investigation-response.dto';
import { ReviewNotifier } from './review-notifier.service';

/** Covers a lost notification and keeps proxies from closing a quiet connection. */
const POLL_MS = 10_000;
/** Clients reconnect after this, which checks their session and access again. */
const MAX_STREAM_MS = 10 * 60_000;
const BATCH_SIZE = 200;
const FINISHED: ReviewRunStatus[] = [ReviewRunStatus.COMPLETED, ReviewRunStatus.FAILED, ReviewRunStatus.CANCELLED];

/** `stream_end` tells the client not to reconnect. `heartbeat` carries no information. */
export type StreamMessage = MessageEvent & { type: string };

/**
 * Live events of one review. PostgreSQL holds every event with a sequence
 * number, so a client that reconnects with its last number misses nothing.
 */
@Injectable()
export class ReviewStreamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: ReviewNotifier,
  ) {}

  /** The caller has checked access: see `ReviewAccessGuard`. */
  stream(reviewId: string, lastEventId?: string): Observable<StreamMessage> {
    let last = parseSequence(lastEventId);
    const deadline = Date.now() + MAX_STREAM_MS;

    const read = async (): Promise<{ messages: StreamMessage[]; open: boolean }> => {
      // The status is read first: once it is final, every event is already visible.
      const run = await this.prisma.reviewRun.findUnique({ where: { id: reviewId }, select: { status: true } });
      const entries = await this.prisma.investigationHistory.findMany({
        where: { reviewRunId: reviewId, sequence: { gt: last } },
        orderBy: { sequence: 'asc' },
        take: BATCH_SIZE,
      });
      last = entries.at(-1)?.sequence ?? last;
      const messages: StreamMessage[] = entries.map((entry) => ({
        id: String(entry.sequence),
        type: entry.action,
        data: HistoryEntryDto.from(entry),
      }));
      const more = entries.length === BATCH_SIZE;
      const ended = !more && (!run || FINISHED.includes(run.status));
      // Without an id Nest would number these itself, and a client would continue from there.
      const id = String(last);
      if (ended) messages.push({ id, type: 'stream_end', data: { status: run?.status ?? null } });
      else if (messages.length === 0) messages.push({ id, type: 'heartbeat', data: {} });
      if (more) {
        const rest = await read();
        return { messages: [...messages, ...rest.messages], open: rest.open };
      }
      return { messages, open: !ended && Date.now() < deadline };
    };

    return merge(this.notifier.changesOf(reviewId), interval(POLL_MS)).pipe(
      map(() => undefined),
      startWith(undefined),
      throttleTime(100, undefined, { leading: true, trailing: true }),
      concatMap(() => from(read())),
      takeWhile(({ open }) => open, true),
      concatMap(({ messages }) => messages),
      takeUntil(this.notifier.closed),
    );
  }
}

const parseSequence = (value: string | undefined): number => {
  const sequence = Number(value);
  return Number.isSafeInteger(sequence) && sequence > 0 && sequence <= 2_147_483_647 ? sequence : 0;
};
