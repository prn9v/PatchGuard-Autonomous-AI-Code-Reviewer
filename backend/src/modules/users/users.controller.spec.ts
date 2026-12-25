import { UsersController } from './users.controller';
import type { UsersService } from './users.service';

it('UsersController updates only the signed-in user', async () => {
  const service = { updateProfile: jest.fn().mockResolvedValue('user') };
  const controller = new UsersController(service as unknown as UsersService);
  const user = { id: 'u', email: 'a@b.co', role: 'USER' } as const;
  await expect(controller.updateProfile(user, { name: 'New' })).resolves.toBe('user');
  expect(service.updateProfile).toHaveBeenCalledWith('u', { name: 'New' });
});
