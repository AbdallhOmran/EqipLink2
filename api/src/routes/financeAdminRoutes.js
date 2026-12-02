import { createFinanceAdminController } from '../controllers/financeAdminController.js';

export function registerFinanceAdminRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createFinanceAdminController(context);
  app.get('/api/admin/statements', requireLogin, requireRole('admin','inspection_admin'), controller.getAdminStatements);
  app.get('/api/inspection/statements', requireLogin, requireRole('inspection_admin'), controller.getInspectionStatements);
  app.get('/api/admin/jobs', requireLogin, requireRole('admin'), controller.getAdminJobs);
  app.get('/api/admin/rentals', requireLogin, requireRole('admin'), controller.getAdminRentals);
  app.get('/api/admin/claims', requireLogin, requireRole('admin'), controller.getAdminClaims);
  app.get('/api/admin/ledger', requireLogin, requireRole('admin'), controller.getAdminLedger);
  app.post('/api/admin/jobs/:id/penalty', requireLogin, requireRole('admin'), controller.postAdminJobsByIdPenalty);
  app.post('/api/admin/statements/generate', requireLogin, requireRole('admin'), controller.postAdminStatementsGenerate);
  app.post('/api/admin/statements/:id/pay', requireLogin, requireRole('admin'), controller.postAdminStatementsByIdPay);
  app.post('/api/admin/statements/:id/release-holdback', requireLogin, requireRole('admin'), controller.postAdminStatementsByIdReleaseHoldback);
  app.get('/api/admin/overview', requireLogin, requireRole('admin'), controller.getAdminOverview);
}
