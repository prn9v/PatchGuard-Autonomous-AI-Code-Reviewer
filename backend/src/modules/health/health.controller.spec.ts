import { HealthController } from './health.controller';
import type { HealthService } from './health.service';

it('HealthController returns the result of the check', async () => {
  const result = { status: 'ok', checks: { database: 'up', redis: 'up' } };
  const controller = new HealthController({ check: () => Promise.resolve(result) } as HealthService);
  await expect(controller.check()).resolves.toBe(result);
});
