import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  const allows = (required: UserRole[] | undefined, role?: UserRole) => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(required);
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ user: role && { role } }) }),
    } as unknown as ExecutionContext;
    return new RolesGuard(reflector).canActivate(context);
  };

  it('checks the role only where one is required', () => {
    expect(allows(undefined)).toBe(true);
    expect(allows(['ADMIN'], 'ADMIN')).toBe(true);
    expect(allows(['ADMIN'], 'USER')).toBe(false);
    expect(allows(['ADMIN'])).toBe(false);
  });
});
