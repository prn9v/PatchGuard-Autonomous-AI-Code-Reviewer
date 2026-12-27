import { Router } from 'express';
import { requireAuth } from './auth';
import { listAccounts, suspend } from './accounts.repository';

export const router = Router();
router.use(requireAuth);

router.get('/accounts', async (_req, res) => {
  res.json(await listAccounts());
});

router.post('/accounts/:id/suspend', async (req, res) => {
  if (res.locals.user.role !== 'admin') {
    res.status(403).json({ error: 'Only admins can suspend accounts' });
    return;
  }
  res.json(await suspend(req.params.id));
});
