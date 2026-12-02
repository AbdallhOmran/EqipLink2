import { createUploadsController } from '../controllers/uploadsController.js';

export function registerUploadsRoutes(context) {
  const { app, requireLogin, requireRole, uploadOnePhoto } = context;
  const controller = createUploadsController(context);
  app.post('/api/uploads', requireLogin, requireRole('inspector','company'), uploadOnePhoto, controller.postUploads);
}
