import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { store } from '../models/store.js';
import { mailIsConfigured, sendTransactionalEmail } from './mailer.js';

export function authToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET || 'local-equiplink-demo-key', { expiresIn: `${config.loginTokenHours}h` });
}

export async function issueAuthEmail(user, kind) {
  store.authTokens = store.authTokens.filter(item => item.userId !== user.id || item.kind !== kind || item.consumedAt);
  const rawToken = randomBytes(32).toString('base64url');
  const token = {
    id: store.createId('auth'),
    userId: user.id,
    tokenHash: createHash('sha256').update(rawToken).digest('hex'),
    kind,
    expiresAt: Date.now() + (kind === 'verify_email' ? 24 : 1) * 60 * 60 * 1000,
    consumedAt: null,
    createdAt: Date.now()
  };
  store.authTokens.unshift(token);
  const base = String(process.env.APP_PUBLIC_URL || 'https://equip-link.abdallhomran.dev').replace(/\/$/, '');
  const action = kind === 'verify_email' ? 'verify' : 'reset';
  const url = `${base}/?${action}=${encodeURIComponent(rawToken)}`;
  const safeName = String(user.name || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const subject = kind === 'verify_email' ? 'Verify your EquipLink email' : 'Reset your EquipLink password';
  await sendTransactionalEmail({
    to: user.email,
    subject,
    html: `<p>Hello ${safeName},</p><p>${kind === 'verify_email' ? 'Confirm your email to activate your EquipLink account.' : 'Choose a new password for your EquipLink account.'}</p><p><a href="${url}">${kind === 'verify_email' ? 'Verify email' : 'Reset password'}</a></p><p>This link expires in ${kind === 'verify_email' ? '24 hours' : '1 hour'}.</p><p>If you did not request this, ignore this message.</p>`
  });
  return { url, delivered: mailIsConfigured() };
}

export function consumeAuthToken(token, kind) {
  const hash = createHash('sha256').update(String(token || '')).digest('hex');
  const record = store.authTokens.find(item => item.kind === kind && !item.consumedAt && item.expiresAt > Date.now() && item.tokenHash === hash);
  if (!record) return null;
  record.consumedAt = Date.now();
  return { record, user: store.users.find(item => item.id === record.userId) };
}
