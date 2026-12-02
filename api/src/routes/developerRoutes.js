import { createDeveloperController } from '../controllers/developerController.js';

export function registerDeveloperRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createDeveloperController(context);
  app.get('/api/dev/accounts', requireLogin, controller.getDevAccounts);
  app.post('/api/dev/advance-time', requireLogin, requireRole('admin'), controller.postDevAdvanceTime);
  app.post('/api/dev/reset', requireLogin, requireRole('admin'), controller.postDevReset);
}
