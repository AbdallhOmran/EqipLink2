// Express app runs the EquipLink demo API and its simple mock workflows.
// This module builds the Express app and provides shared dependencies to feature routes.
import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createStore, store } from './models/store.js';
import { pool } from './db/pool.js';
import { attachStatePersistence } from './db/stateStore.js';
import { mailIsConfigured, sendTransactionalEmail } from './services/mailer.js';
import { saveInspectionImage } from './services/objectStorage.js';
import { createPaymobCheckout, paymobIsConfigured, paymobMode, refundPaymobTransaction, verifyPaymobTransaction } from './services/paymob.js';
import { calculateQuote, calculateRentalPrice, bps } from './domain/pricing.js';
import { calculateLiability, settleDeposit } from './domain/claimRules.js';
import { allowedActions } from './domain/rentalRules.js';
import { certificationPaid, renterPaid, returnReserve, inspectionEarned, rentalSettled, ownerShareRecovered, depositReleased, customerRefundPaid, customerRefundToWallet, reverseReturnReserve, rentalCancelled, walletFunded, walletWithdrawal, isBalanced } from './domain/ledgerPostings.js';

import { registerRoutes } from './routes/index.js';
import { createUploadOnePhoto } from './middleware/uploadImage.js';
import { createInspectionService } from './services/inspectionService.js';
import { fail } from './middleware/httpErrors.js';
import { ADMIN_PERMISSIONS, adminHasPermission, adminPermissionForPath, isRootAdmin, requireLogin, requireRole, requireRootAdmin } from './middleware/authMiddleware.js';
import { loginRateLimit, registrationRateLimit, rateLimitAuth } from './middleware/authRateLimit.js';
import { normalizeVerificationCode } from './utils/verification.js';
import { authToken, consumeAuthToken, issueAuthEmail } from './services/authService.js';
import { equipmentInspection, equipmentWithInspection } from './services/equipmentService.js';
import { checkoutIsConfigured, checkoutMode, createCheckout, mockPaymentsEnabled } from './services/paymentService.js';
import { notify } from './services/notificationService.js';
import { ensureWalletAccount, getAccountBalance, postLedger, withCompanyAccounts } from './services/ledgerService.js';
import { cairoDate, earlyReturnRefundCap, renterRefundDue, beginRentalReturn, findRental, ensureReturnCode, rentalView, quoteRental } from './services/rentalService.js';
import { walletIdForUser } from './services/walletService.js';
import { sweepDemo, approvedDamageAmount, returnInspectionFailed, finishRental, reconcileCompletedDamagedEquipment, cancelPaidRental } from './services/settlementService.js';
export function createApp({ beforeRequest } = {}) {
  const app = express(); app.disable('x-powered-by'); app.use((request, response, next) => { response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('X-Frame-Options', 'DENY'); response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()'); next(); }); const allowedWebOrigins=[process.env.WEB_ORIGIN||'http://localhost:5173',...(process.env.WEB_ORIGINS||'').split(',')].map(origin=>origin.trim()).filter(Boolean); app.use(cors({ origin: allowedWebOrigins })); app.use(express.json({ limit: '64kb' }));
  if (beforeRequest) app.use((request, response, next) => { Promise.resolve().then(() => beforeRequest(request)).then(() => next()).catch(error => { console.error('Request initialization failed:', error.message); if (!response.headersSent) response.status(503).json({ error: 'The service is starting or its database is unavailable. Please try again.' }); }); });
  const uploadDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../uploads');
  const imageExtensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' };
  const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes }, fileFilter: (req, file, done) => imageExtensions[file.mimetype] ? done(null, true) : done(new Error('Choose a valid image to upload.')) });
  const uploadOnePhoto = createUploadOnePhoto(photoUpload);
  const { certificationPaymentFor, recordCertificationJob } = createInspectionService({ store, config, bps, ensureWalletAccount, getAccountBalance, postLedger, certificationPaid, notify });
  app.use('/uploads', express.static(uploadDirectory));
  attachStatePersistence(app);
  app.use('/api/rentals/:id/actions', requireLogin, (req, res, next) => req.body?.action === 'pay' ? fail(res, 409, 'Use secure checkout to pay for this rental.') : next());
  const context = { app, express, multer, bcrypt, cors, jwt, createHash, randomBytes, randomInt, timingSafeEqual, path, fileURLToPath, config, createStore, store, pool, attachStatePersistence, mailIsConfigured, sendTransactionalEmail, saveInspectionImage, createPaymobCheckout, paymobIsConfigured, paymobMode, refundPaymobTransaction, verifyPaymobTransaction, calculateQuote, calculateRentalPrice, bps, calculateLiability, settleDeposit, allowedActions, certificationPaid, renterPaid, returnReserve, inspectionEarned, rentalSettled, ownerShareRecovered, depositReleased, customerRefundPaid, customerRefundToWallet, reverseReturnReserve, rentalCancelled, walletFunded, walletWithdrawal, isBalanced, fail, normalizeVerificationCode, equipmentInspection, equipmentWithInspection, mockPaymentsEnabled, checkoutMode, checkoutIsConfigured, createCheckout, authToken, issueAuthEmail, consumeAuthToken, rateLimitAuth, loginRateLimit, registrationRateLimit, ADMIN_PERMISSIONS, isRootAdmin, adminHasPermission, adminPermissionForPath, requireLogin, requireRole, requireRootAdmin, cairoDate, earlyReturnRefundCap, renterRefundDue, notify, beginRentalReturn, postLedger, withCompanyAccounts, walletIdForUser, findRental, ensureReturnCode, rentalView, quoteRental, uploadOnePhoto, certificationPaymentFor, recordCertificationJob, sweepDemo, approvedDamageAmount, returnInspectionFailed, finishRental, reconcileCompletedDamagedEquipment, cancelPaidRental, getAccountBalance, ensureWalletAccount };
  registerRoutes(context);
  return app;
}

