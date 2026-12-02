import { createCompanyAdminController } from '../controllers/companyAdminController.js';

export function registerCompanyAdminRoutes(context) {
  const { app, requireLogin, requireRole, requireRootAdmin } = context;
  const controller = createCompanyAdminController(context);
  app.get('/api/admin/users', requireLogin, requireRootAdmin, controller.getAdminUsers);
  app.post('/api/admin/users', requireLogin, requireRootAdmin, controller.postAdminUsers);
  app.patch('/api/admin/users/:id', requireLogin, requireRootAdmin, controller.patchAdminUsersById);
  app.delete('/api/admin/users/:id', requireLogin, requireRootAdmin, controller.deleteAdminUsersById);
  app.get('/api/companies', requireLogin, requireRole('admin'), controller.getCompanies);
  app.post('/api/companies/:id/approve', requireLogin, requireRole('admin'), controller.postCompaniesByIdApprove);
  app.post('/api/companies/:id/reject', requireLogin, requireRole('admin'), controller.postCompaniesByIdReject);
  app.get('/api/admin/inspection-companies', requireLogin, requireRole('admin'), controller.getAdminInspectionCompanies);
  app.post('/api/admin/inspection-companies', requireLogin, requireRole('admin'), controller.postAdminInspectionCompanies);
  app.get('/api/inspection/inspectors', requireLogin, requireRole('inspection_admin'), controller.getInspectionInspectors);
  app.post('/api/inspection/inspectors', requireLogin, requireRole('inspection_admin'), controller.postInspectionInspectors);
}
