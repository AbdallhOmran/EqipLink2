import { fail } from './httpErrors.js';

export function rateLimitAuth({ limit, windowMs }) {
  const attempts = new Map();
  return (request, response, next) => {
    const key = String(request.ip || request.socket.remoteAddress || 'unknown');
    const now = Date.now();
    let entry = attempts.get(key);
    if (!entry || now - entry.startedAt >= windowMs) {
      entry = { startedAt: now, count: 0 };
      attempts.set(key, entry);
    }
    if (entry.count >= limit) return fail(response, 429, 'Too many attempts. Please wait before trying again.');
    entry.count += 1;
    if (attempts.size > 10000) {
      for (const [address, item] of attempts) {
        if (now - item.startedAt >= windowMs) attempts.delete(address);
      }
    }
    next();
  };
}

export const loginRateLimit = rateLimitAuth({ limit: 10, windowMs: 15 * 60 * 1000 });
export const registrationRateLimit = rateLimitAuth({ limit: 8, windowMs: 60 * 60 * 1000 });
