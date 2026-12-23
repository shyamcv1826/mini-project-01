/**
 * Dedicated configurable path for the isolated Administrator portal.
 * Override via VITE_ADMIN_PORTAL_PATH (e.g. /mb-portal-access).
 * Legacy /admin and /admin/* routes always return 404 Not Found.
 */
export function normalizeRoutePath(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '/mb-portal-access';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const withoutTrailing = withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
  return withoutTrailing.toLowerCase();
}

export const ADMIN_PORTAL_PATH: string = normalizeRoutePath(
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ADMIN_PORTAL_PATH) || '/mb-portal-access',
);

export function isAdminPortalPath(pathname: string): boolean {
  const norm = normalizeRoutePath(pathname);
  return norm === ADMIN_PORTAL_PATH || norm.startsWith(`${ADMIN_PORTAL_PATH}/`);
}

export function isBlockedLegacyAdminPath(pathname: string): boolean {
  const norm = normalizeRoutePath(pathname);
  if (ADMIN_PORTAL_PATH === '/admin') return false;
  return norm === '/admin' || norm.startsWith('/admin/');
}
