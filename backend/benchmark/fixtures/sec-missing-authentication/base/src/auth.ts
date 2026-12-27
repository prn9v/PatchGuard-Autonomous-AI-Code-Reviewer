import type { NextFunction, Request, Response } from 'express';

export interface CurrentUser {
  id: string;
  role: 'member' | 'admin';
}

const sessions = new Map<string, CurrentUser>([
  ['token-ada', { id: 'ada', role: 'member' }],
  ['token-bob', { id: 'bob', role: 'member' }],
  ['token-root', { id: 'root', role: 'admin' }],
]);

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = sessions.get((req.headers.authorization ?? '').replace('Bearer ', ''));
  if (!user) {
    res.status(401).json({ error: 'Sign in first' });
    return;
  }
  res.locals.user = user;
  next();
}
