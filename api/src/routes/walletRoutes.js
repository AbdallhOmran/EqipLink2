import { createWalletController } from '../controllers/walletController.js';

export function registerWalletRoutes(context) {
  const { app, requireLogin, requireRole } = context;
  const controller = createWalletController(context);
  app.get('/api/wallet', requireLogin, requireRole('company','inspection_admin'), controller.getWallet);
  app.post('/api/wallet/topup', requireLogin, requireRole('company'), controller.postWalletTopup);
  app.post('/api/wallet/withdraw', requireLogin, requireRole('company','inspection_admin'), controller.postWalletWithdraw);
}
