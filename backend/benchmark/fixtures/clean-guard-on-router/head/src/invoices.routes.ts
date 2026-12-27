import { Router } from 'express';
import { requireAuth } from './auth';

const invoices = [{ id: 'inv-1', customer: 'Acme GmbH', cents: 125_00 }];

export const router = Router();
router.use(requireAuth);

router.get('/invoices', (_req, res) => {
  res.json(invoices);
});

router.get('/invoices/:id', (req, res) => {
  const invoice = invoices.find(({ id }) => id === req.params.id);
  if (!invoice) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(invoice);
});
