/**
 * Admin portal path routing.
 * Primary Admin Login Gate lives at /admin.
 * Also supports an optional custom alias via VITE_ADMIN_PORTAL_PATH (defaulting to /mb-portal-access).
 */
export function normalizeRoutePath(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '/admin';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const withoutTrailing = withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
  return withoutTrailing.toLowerCase();
}

export const ADMIN_PORTAL_PATH: string = '/admin';

export const ADMIN_PORTAL_ALIAS: string = normalizeRoutePath(
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ADMIN_PORTAL_PATH) || '/mb-portal-access',
);

export function isAdminPortalPath(pathname: string): boolean {
  const norm = normalizeRoutePath(pathname);
  if (norm === ADMIN_PORTAL_PATH || norm.startsWith(`${ADMIN_PORTAL_PATH}/`)) return true;
  if (ADMIN_PORTAL_ALIAS && (norm === ADMIN_PORTAL_ALIAS || norm.startsWith(`${ADMIN_PORTAL_ALIAS}/`))) return true;
  return false;
}

export function isBlockedLegacyAdminPath(_pathname: string): boolean {
  return false;
}

