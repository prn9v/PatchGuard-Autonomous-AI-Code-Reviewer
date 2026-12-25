import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import type { GithubConnectionService } from './github-connection.service';
import { GithubController } from './github.controller';

it('GithubController acts for the signed-in user', async () => {
  const user: AuthenticatedUser = { id: 'u', email: 'a@b.co', role: 'USER' };
  const service = {
    status: jest.fn().mockResolvedValue('status'),
    connectUrls: jest.fn().mockResolvedValue('urls'),
    connect: jest.fn().mockResolvedValue('connection'),
  };
  const controller = new GithubController(service as unknown as GithubConnectionService);
  const dto = { code: 'c', state: 's' };
  await expect(controller.status(user)).resolves.toBe('status');
  await expect(controller.connectUrls(user)).resolves.toBe('urls');
  await expect(controller.connect(user, dto)).resolves.toBe('connection');
  expect(service.connect).toHaveBeenCalledWith(user, dto);
});
