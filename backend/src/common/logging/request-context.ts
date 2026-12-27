import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Job } from 'bullmq';

/** What belongs together in the logs. */
export interface RequestContext {
  /** Of the HTTP request that caused the work. Jobs keep it, so one id leads from the click to the last log line. */
  requestId: string;
  jobId?: string;
  queue?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const currentContext = (): RequestContext | undefined => storage.getStore();
export const runInContext = <T>(context: RequestContext, run: () => T): T => storage.run(context, run);

/** Added to the data of a job. */
export const traceData = (): { requestId?: string } => {
  const requestId = currentContext()?.requestId;
  return requestId ? { requestId } : {};
};

export const runJobInContext = <T>(job: Job<{ requestId?: string }>, run: () => T): T =>
  runInContext({ requestId: job.data.requestId ?? randomUUID(), jobId: job.id, queue: job.queueName }, run);
