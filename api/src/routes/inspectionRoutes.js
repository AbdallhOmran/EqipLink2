import { createInspectionController } from '../controllers/inspectionController.js';

export function registerInspectionRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createInspectionController(context);
  app.get('/api/inspection/jobs', requireLogin, requireRole('inspection_admin','inspector','admin'), controller.getInspectionJobs);
  app.post('/api/inspection/jobs/:id/accept', requireLogin, requireRole('inspection_admin'), controller.postInspectionJobsByIdAccept);
  app.post('/api/inspection/jobs/:id/reassign', requireLogin, requireRole('inspection_admin'), controller.postInspectionJobsByIdReassign);
  app.post('/api/inspection/jobs/:id/start', requireLogin, requireRole('inspector'), controller.postInspectionJobsByIdStart);
  app.post('/api/inspection/jobs/:id/submit', requireLogin, requireRole('inspector'), controller.postInspectionJobsByIdSubmit);
  app.post('/api/inspection/jobs/:id/cannot-perform', requireLogin, requireRole('inspector','inspection_admin'), controller.postInspectionJobsByIdCannotPerform);
  app.post('/api/inspection/jobs/:id/approve', requireLogin, requireRole('inspection_admin'), controller.postInspectionJobsByIdApprove);
  app.post('/api/inspection/jobs/:id/rework', requireLogin, requireRole('inspection_admin'), controller.postInspectionJobsByIdRework);
}
