import { createNotificationController } from '../controllers/notificationController.js';

export function registerNotificationRoutes(context) {
  const { app, requireLogin } = context;
  const controller = createNotificationController(context);
  app.get('/api/notifications', requireLogin, controller.getNotifications);
  app.post('/api/notifications/read-all', requireLogin, controller.postNotificationsReadAll);
  app.post('/api/notifications/:id/read', requireLogin, controller.postNotificationsByIdRead);
}
