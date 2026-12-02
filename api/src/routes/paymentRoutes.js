import { createPaymentController } from '../controllers/paymentController.js';

export function registerPaymentRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createPaymentController(context);
  app.post('/api/payments/mock/:id/complete', requireLogin, controller.postPaymentsMockByIdComplete);
  app.post('/api/payments/paymob/webhook', controller.postPaymentsPaymobWebhook);
  app.post('/api/rentals/:id/checkout', requireLogin, requireRole('company'), controller.postRentalsByIdCheckout);
  app.get('/api/payments/:id', requireLogin, controller.getPaymentsById);
}
