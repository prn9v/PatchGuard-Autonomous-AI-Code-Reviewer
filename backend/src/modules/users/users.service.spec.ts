import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from './users.service';

it('UsersService reports a taken email as a conflict', async () => {
  const error = new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: '7' });
  const prisma = { user: { create: jest.fn().mockRejectedValue(error) } };
  const users = new UsersService(prisma as unknown as PrismaService);
  await expect(
    users.create({ name: 'Ada', email: 'ada@example.com', passwordHash: 'h' }),
  ).rejects.toThrow(ConflictException);
});
