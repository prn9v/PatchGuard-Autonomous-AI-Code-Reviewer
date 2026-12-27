/** The evaluation was cancelled. */
export class EvaluationStoppedError extends Error {
  constructor() {
    super('The evaluation is no longer active');
    this.name = 'EvaluationStoppedError';
  }
}

/** Trying again cannot help. The message is shown to people. */
export class InvalidEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidEvaluationError';
  }
}
