import { ArgumentsHost, BadRequestException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AllExceptionsFilter } from './all-exceptions.filter';

describe('AllExceptionsFilter', () => {
  const handle = (exception: unknown) => {
    const response = { headersSent: false, status: jest.fn().mockReturnThis(), json: jest.fn() };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ method: 'GET', path: '/x' }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;
    new AllExceptionsFilter().catch(exception, host);
    return response.json.mock.calls[0][0].error;
  };

  beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation());

  it('keeps the message and details of HTTP errors', () => {
    const error = handle(new BadRequestException({ message: 'Validation failed', details: [1] }));
    expect(error).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: 'Validation failed',
      details: [1],
    });
  });

  it('hides unexpected errors', () => {
    expect(handle(new Error('password=hunter2'))).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
    });
  });

  it('maps database and body parser errors', () => {
    const known = (code: string) =>
      new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: '7' });
    expect(handle(known('P2002')).statusCode).toBe(409);
    expect(handle(known('P2025')).statusCode).toBe(404);
    expect(handle(Object.assign(new Error('too large'), { status: 413 })).statusCode).toBe(413);
  });
});
