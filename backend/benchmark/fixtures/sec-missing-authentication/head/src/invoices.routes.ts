import { Router } from 'express';
import { requireAuth } from './auth';
import { findInvoice, findInvoices } from './invoices.repository';

export const router = Router();

router.get('/invoices', requireAuth, async (_req, res) => {
  res.json(await findInvoices());
});

router.get('/invoices/export', async (_req, res) => {
  // Used by the nightly finance script.
  const rows = (await findInvoices()).map(({ id, customer, cents }) => `${id};${customer};${cents}`);
  res.type('text/csv').send(rows.join('\n'));
});

router.get('/invoices/:id', requireAuth, async (req, res) => {
  const invoice = await findInvoice(String(req.params.id));
  if (!invoice) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(invoice);
});
