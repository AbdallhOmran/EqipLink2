import { createPlatformController } from '../controllers/platformController.js';

export function registerPlatformRoutes(context) {
  const { app } = context;
  const controller = createPlatformController(context);
  app.get('/api/health', controller.getHealth);
  app.get('/api/platform/status', controller.getPlatformStatus);
}
