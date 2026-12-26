import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import type { PullRequestImportService } from './pull-request-import.service';
import { PullRequestsController } from './pull-requests.controller';
import type { PullRequestsService } from './pull-requests.service';

it('PullRequestsController scopes every read to the signed-in user', async () => {
  const user: AuthenticatedUser = { id: 'u', email: 'a@b.co', role: 'USER' };
  const service = { list: jest.fn(), get: jest.fn().mockResolvedValue('item') };
  const controller = new PullRequestsController(service as unknown as PullRequestsService, {} as PullRequestImportService);
  const query = { page: 1, pageSize: 20, sortOrder: 'desc', sortBy: 'createdAt' } as const;
  await controller.list(user, query);
  await expect(controller.get(user, 'id')).resolves.toBe('item');
  expect(service.list).toHaveBeenCalledWith(user, query);
  expect(service.get).toHaveBeenCalledWith(user, 'id');
});
