import type { Request } from 'express';
import { WebhooksController } from './webhooks.controller';
import type { WebhooksService } from './webhooks.service';

it('WebhooksController passes the raw body and GitHub headers on', async () => {
  const receive = jest.fn().mockResolvedValue({ result: 'accepted' });
  const controller = new WebhooksController({ receive } as unknown as WebhooksService);
  const body = Buffer.from('{}');
  await controller.receive({ body } as Request, 'sha256=x', 'delivery', 'pull_request');
  expect(receive).toHaveBeenCalledWith({
    body,
    signature: 'sha256=x',
    deliveryId: 'delivery',
    eventType: 'pull_request',
  });
});
