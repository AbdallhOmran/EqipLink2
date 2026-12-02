import { createRentalController } from '../controllers/rentalController.js';

export function registerRentalRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createRentalController(context);
  app.get('/api/rentals', requireLogin, controller.getRentals);
  app.post('/api/rentals', requireLogin, requireRole('company'), controller.postRentals);
  app.get('/api/rentals/:id', requireLogin, controller.getRentalsById);
  app.post('/api/rentals/:id/agreement-code', requireLogin, requireRole('company'), controller.postRentalsByIdAgreementCode);
  app.post('/api/rentals/:id/actions', requireLogin, controller.postRentalsByIdActions);
}
