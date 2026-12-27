import { Router } from 'express';
import { getMember } from './members.service';

export const router = Router();

router.get('/members/:id', async (req, res) => {
  const member = await getMember(req.params.id);
  if (!member) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(member);
});
