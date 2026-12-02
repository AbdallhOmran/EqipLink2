import jwt from 'jsonwebtoken';
import { store } from '../models/store.js';
import { fail } from './httpErrors.js';

export const ADMIN_PERMISSIONS = ['dashboard', 'companies', 'inspections', 'rentals', 'claims', 'finance'];

export function isRootAdmin(user) {
  return user?.role === 'admin' && user.isRootAdmin === true;
}

export function adminHasPermission(user, permission) {
  return isRootAdmin(user) || (user?.role === 'admin' && (user.adminPermissions || []).includes(permission));
}

export function adminPermissionForPath(path) {
  path = String(path || '').replace(/^\/api(?=\/)/, '');
  if (path === '/admin/overview') return 'dashboard';
  if (path === '/companies' || path.startsWith('/companies/')) return 'companies';
  if (path.startsWith('/admin/inspection-companies') || path.startsWith('/admin/jobs')) return 'inspections';
  if (path.startsWith('/admin/rentals/') && path.endsWith('/recalculate-settlement')) return 'claims';
  if (path.startsWith('/admin/rentals/') && (path.endsWith('/refund') || path.endsWith('/payout'))) return 'finance';
  if (path.startsWith('/admin/rentals')) return 'rentals';
  if (path.startsWith('/admin/claims')) return 'claims';
  if (path.startsWith('/admin/statements') || path.startsWith('/admin/ledger')) return 'finance';
  if (path.startsWith('/dev/')) return 'root';
  return null;
}

export function requireLogin(request, response, next) {
  try {
    const token = (request.headers.authorization || '').replace('Bearer ', '');
    if (!token) return fail(response, 401, 'Please sign in to continue.');
    const payload = jwt.verify(token, process.env.JWT_SECRET || 'local-equiplink-demo-key');
    request.user = store.users.find(user => user.id === payload.userId);
    if (!request.user) return fail(response, 401, 'Please sign in to continue.');
    next();
  } catch {
    return fail(response, 401, 'Please sign in to continue.');
  }
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!roles.includes(request.user.role)) return fail(response, 403, 'You do not have access to this action.');
    if (request.user.role === 'admin' && !isRootAdmin(request.user)) {
      const permission = adminPermissionForPath(request.path);
      if (!permission || permission === 'root' || !adminHasPermission(request.user, permission)) {
        return fail(response, 403, 'Your administrator account does not have permission for this action.');
      }
    }
    next();
  };
}

export function requireRootAdmin(request, response, next) {
  return isRootAdmin(request.user)
    ? next()
    : fail(response, 403, 'Only the platform administrator can manage administrator accounts.');
}
