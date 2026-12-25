/** The review was cancelled, superseded, or taken over by another worker. Nothing may be written any more. */
export class ReviewStoppedError extends Error {
  constructor() {
    super('The review is no longer active');
    this.name = 'ReviewStoppedError';
  }
}

/** This process is shutting down. The review continues later from its last checkpoint. */
export class WorkerShutdownError extends Error {
  constructor() {
    super('The worker is shutting down');
    this.name = 'WorkerShutdownError';
  }
}

/** Trying again cannot help. The message is shown to people. */
export class PermanentReviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentReviewError';
  }
}
