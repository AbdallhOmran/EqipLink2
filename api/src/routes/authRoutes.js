import { createAuthController } from '../controllers/authController.js';

export function registerAuthRoutes(context) {
  const { app, requireLogin, loginRateLimit, registrationRateLimit } = context;
  const controller = createAuthController(context);
  app.post('/api/auth/login', loginRateLimit, controller.postAuthLogin);
  app.post('/api/auth/register', registrationRateLimit, controller.postAuthRegister);
  app.post('/api/auth/verify-email', controller.postAuthVerifyEmail);
  app.post('/api/auth/resend-verification', loginRateLimit, controller.postAuthResendVerification);
  app.post('/api/auth/forgot-password', loginRateLimit, controller.postAuthForgotPassword);
  app.post('/api/auth/reset-password', controller.postAuthResetPassword);
  app.post('/api/auth/demo/:userId', controller.postAuthDemoByUserId);
  app.get('/api/auth/me', requireLogin, controller.getAuthMe);
}
