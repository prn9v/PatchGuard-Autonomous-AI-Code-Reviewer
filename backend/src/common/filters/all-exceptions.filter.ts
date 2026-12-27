import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { currentContext } from '../logging/request-context';
import type { ErrorBodyDto } from '../dto/error-response.dto';

/** Turns every error into `{ error }`. Unexpected errors are logged, never sent to the client. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    const error = this.toErrorBody(exception);

    if (error.statusCode >= 500 && !(exception instanceof HttpException)) {
      this.logger.error(
        `${request.method} ${request.path} failed`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    if (response.headersSent) return;
    const requestId = currentContext()?.requestId;
    response.status(error.statusCode).json({ error: { ...error, ...(requestId ? { requestId } : {}) } });
  }

  private toErrorBody(exception: unknown): ErrorBodyDto {
    if (exception instanceof HttpException) return this.fromHttpException(exception);
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') return body(HttpStatus.CONFLICT, 'Resource already exists');
      if (exception.code === 'P2025') return body(HttpStatus.NOT_FOUND, 'Resource not found');
    }
    const status = clientErrorStatus(exception);
    if (status) return body(status, 'The request could not be read');
    return body(HttpStatus.INTERNAL_SERVER_ERROR, 'Internal server error');
  }

  private fromHttpException(exception: HttpException): ErrorBodyDto {
    const status = exception.getStatus();
    const payload = exception.getResponse();
    if (typeof payload === 'string') return body(status, payload);
    const { message, details } = payload as { message?: unknown; details?: unknown };
    return body(status, typeof message === 'string' ? message : exception.message, details);
  }
}

function body(statusCode: number, message: string, details?: unknown): ErrorBodyDto {
  const code = HttpStatus[statusCode] ?? 'ERROR';
  return { statusCode, code, message, ...(details === undefined ? {} : { details }) };
}

/** Express body parsers throw plain errors that carry a 4xx `status`. */
function clientErrorStatus(exception: unknown): number | undefined {
  if (!(exception instanceof Error) || !('status' in exception)) return undefined;
  const { status } = exception;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}
