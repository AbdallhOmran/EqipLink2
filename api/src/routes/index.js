// Registers the API feature routes.
import { registerPlatformRoutes } from './platformRoutes.js';
import { registerUploadsRoutes } from './uploadsRoutes.js';
import { registerAuthRoutes } from './authRoutes.js';
import { registerPaymentRoutes } from './paymentRoutes.js';
import { registerWalletRoutes } from './walletRoutes.js';
import { registerSettlementRoutes } from './settlementRoutes.js';
import { registerDeveloperRoutes } from './developerRoutes.js';
import { registerEquipmentRoutes } from './equipmentRoutes.js';
import { registerCompanyAdminRoutes } from './companyAdminRoutes.js';
import { registerInspectionRoutes } from './inspectionRoutes.js';
import { registerRentalRoutes } from './rentalRoutes.js';
import { registerNotificationRoutes } from './notificationRoutes.js';
import { registerFinanceAdminRoutes } from './financeAdminRoutes.js';

export function registerRoutes(context) {
  registerPlatformRoutes(context);
  registerUploadsRoutes(context);
  registerAuthRoutes(context);
  registerPaymentRoutes(context);
  registerWalletRoutes(context);
  registerSettlementRoutes(context);
  registerDeveloperRoutes(context);
  registerEquipmentRoutes(context);
  registerCompanyAdminRoutes(context);
  registerInspectionRoutes(context);
  registerRentalRoutes(context);
  registerNotificationRoutes(context);
  registerFinanceAdminRoutes(context);
}
