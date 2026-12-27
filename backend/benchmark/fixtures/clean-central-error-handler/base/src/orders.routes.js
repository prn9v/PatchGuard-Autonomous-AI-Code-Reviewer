const { Router } = require('express');

function createRouter(orders) {
  const router = Router();

  router.get('/orders/:id', async (req, res) => {
    try {
      res.json(await orders.find(req.params.id));
    } catch (error) {
      res.status(500).json({ error: 'Something went wrong' });
    }
  });

  return router;
}

module.exports = { createRouter };
