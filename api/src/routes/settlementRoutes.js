import { createSettlementController } from '../controllers/settlementController.js';

export function registerSettlementRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createSettlementController(context);
  app.post('/api/admin/rentals/:id/refund', requireLogin, requireRole('admin'), controller.postAdminRentalsByIdRefund);
  app.post('/api/admin/rentals/:id/payout', requireLogin, requireRole('admin'), controller.postAdminRentalsByIdPayout);
  app.post('/api/admin/rentals/:id/recalculate-settlement', requireLogin, requireRole('admin'), controller.postAdminRentalsByIdRecalculateSettlement);
}
