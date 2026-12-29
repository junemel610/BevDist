const { Router } = require('express');
const { paymentController, splitPaymentController } = require('../controllers/paymentController');
const { asyncHandler } = require('../middleware/errors');
const { idParam, paymentBody, splitPaymentBody } = require('../middleware/validate');
function paymentRoutes(pool) {
  const router = Router();
  router.post('/:customerId/payments', idParam('customerId'), paymentBody, asyncHandler(paymentController(pool)));
  router.post('/:customerId/payments/split', idParam('customerId'), splitPaymentBody, asyncHandler(splitPaymentController(pool)));
  return router;
}
module.exports = { paymentRoutes };
