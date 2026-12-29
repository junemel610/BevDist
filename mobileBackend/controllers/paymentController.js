const { recordPayment, recordSplitPayment } = require('../services/paymentService');
const paymentController = pool => async (req, res) => {
  const id = await recordPayment(pool, { ...req.body, customerId: req.params.customerId }, req.user.id);
  res.status(201).json({ id });
};
const splitPaymentController = pool => async (req, res) => {
  const ids = await recordSplitPayment(pool, { ...req.body, customerId: req.params.customerId }, req.user.id);
  res.status(201).json({ ids });
};
module.exports = { paymentController, splitPaymentController };
