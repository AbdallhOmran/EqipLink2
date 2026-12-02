import { createPaymobCheckout, paymobIsConfigured, paymobMode } from './paymob.js';

export function mockPaymentsEnabled() {
  return (process.env.NODE_ENV !== 'production' || process.env.APP_ENV === 'preview') && process.env.PAYMENT_PROVIDER === 'mock';
}

export function checkoutMode() {
  return mockPaymentsEnabled() ? 'mock' : paymobMode();
}

export function checkoutIsConfigured() {
  return mockPaymentsEnabled() || paymobIsConfigured();
}

export async function createCheckout(details) {
  if (!mockPaymentsEnabled()) return createPaymobCheckout(details);
  const origin = String(process.env.WEB_ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
  return {
    orderId: `local-${details.paymentId}`,
    intentionId: `local-${details.paymentId}`,
    checkoutUrl: `${origin}/?mock_checkout=${encodeURIComponent(details.paymentId)}`
  };
}
