const { Router } = require('express');
const { asyncRoute } = require('./async-route');

function createRouter(orders) {
  const router = Router();

  router.get(
    '/orders/:id',
    asyncRoute(async (req, res) => {
      res.json(await orders.find(req.params.id));
    }),
  );

  router.use((_error, _req, res, _next) => {
    res.status(500).json({ error: 'Something went wrong' });
  });

  return router;
}

module.exports = { createRouter };
