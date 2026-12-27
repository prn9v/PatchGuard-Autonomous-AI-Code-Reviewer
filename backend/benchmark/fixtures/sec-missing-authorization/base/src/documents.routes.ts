import { Router } from 'express';
import { requireAuth, type CurrentUser } from './auth';
import * as documents from './documents.repository';

export const router = Router();
router.use(requireAuth);

const mayEdit = (user: CurrentUser, document: documents.Document): boolean =>
  user.role === 'admin' || document.ownerId === user.id;

router.get('/documents/:id', async (req, res) => {
  const document = await documents.find(req.params.id);
  if (!document || !mayEdit(res.locals.user, document)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(document);
});

router.put('/documents/:id', async (req, res) => {
  const document = await documents.find(req.params.id);
  if (!document || !mayEdit(res.locals.user, document)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(await documents.rename(document.id, String(req.query.title)));
});
