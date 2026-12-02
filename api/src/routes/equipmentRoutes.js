import { createEquipmentController } from '../controllers/equipmentController.js';

export function registerEquipmentRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createEquipmentController(context);
  app.get('/api/equipment', requireLogin, controller.getEquipment);
  app.get('/api/equipment/mine', requireLogin, requireRole('company'), controller.getEquipmentMine);
  app.get('/api/equipment/:id', requireLogin, controller.getEquipmentById);
  app.patch('/api/equipment/:id/pause', requireLogin, requireRole('company'), controller.patchEquipmentByIdPause);
  app.post('/api/equipment', requireLogin, requireRole('company'), controller.postEquipment);
  app.patch('/api/equipment/:id/pricing', requireLogin, requireRole('company'), controller.patchEquipmentByIdPricing);
  app.post('/api/equipment/:id/checkout', requireLogin, requireRole('company'), controller.postEquipmentByIdCheckout);
  app.post('/api/equipment/:id/recertify', requireLogin, requireRole('company'), controller.postEquipmentByIdRecertify);
}
