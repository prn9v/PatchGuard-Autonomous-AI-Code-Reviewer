import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { LogFormat } from '../../config/validation';
import { currentContext } from './request-context';

/** One JSON object per line, or readable text. Every line carries the id of the request or job that it belongs to. */
export class AppLogger extends ConsoleLogger {
  constructor(format: LogFormat) {
    super({ json: format === LogFormat.Json, colors: format === LogFormat.Text && Boolean(process.stdout.isTTY) });
  }

  protected override getJsonLogObject(...args: Parameters<ConsoleLogger['getJsonLogObject']>) {
    const { timestamp, message, ...rest } = super.getJsonLogObject(...args);
    // Structured messages become fields, so that a log search can filter by them.
    const fields = isFields(message) ? message : { message };
    return { ...rest, timestamp: new Date(timestamp).toISOString(), ...currentContext(), ...fields } as never;
  }

  protected override formatMessage(level: LogLevel, message: unknown, ...rest: [string, string, string, string]): string {
    const requestId = currentContext()?.requestId;
    const text = isFields(message) ? String(message.message) : message;
    return super.formatMessage(level, requestId ? `${String(text)} [${requestId.slice(0, 8)}]` : text, ...rest);
  }
}

const isFields = (value: unknown): value is { message: string } =>
  typeof value === 'object' && value !== null && 'message' in value && !(value instanceof Error);
