import { auth } from './firebase.ts';

let inMemorySessionToken: string | null = null;
let inMemoryRefreshToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setSessionToken(token: string | null, refreshToken?: string | null): void {
  inMemorySessionToken = token;
  if (refreshToken !== undefined) {
    inMemoryRefreshToken = refreshToken;
  } else if (token === null) {
    inMemoryRefreshToken = null;
  }
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export function getRefreshToken(): string | null {
  return inMemoryRefreshToken;
}

async function rotateAccessToken(): Promise<string | null> {
  if (!inMemoryRefreshToken) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: inMemoryRefreshToken }),
      });
      if (!res.ok) {
        inMemorySessionToken = null;
        inMemoryRefreshToken = null;
        return null;
      }
      const data = (await res.json()) as { token?: string; refreshToken?: string };
      if (!data.token) {
        inMemorySessionToken = null;
        inMemoryRefreshToken = null;
        return null;
      }
      inMemorySessionToken = data.token;
      if (data.refreshToken) {
        inMemoryRefreshToken = data.refreshToken;
      }
      return data.token;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (inMemorySessionToken) {
    return inMemorySessionToken;
  }
  await auth.authStateReady();
  const firebaseUser = auth.currentUser;
  if (!firebaseUser) return null;
  return firebaseUser.getIdToken();
}

export async function apiFetch<T = unknown>(
  input: string,
  init: RequestInit = {},
  options: { requireAuth?: boolean; _retriedAfterRefresh?: boolean } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const token = options.requireAuth === false ? null : await getActiveBearerToken();

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(input, { ...init, headers, credentials: init.credentials ?? 'include' });

  // Attempt single-flight rotating token refresh on expired short-lived access tokens
  if (
    res.status === 401 &&
    options.requireAuth !== false &&
    !options._retriedAfterRefresh &&
    inMemoryRefreshToken &&
    input !== '/api/auth/refresh'
  ) {
    const nextToken = await rotateAccessToken();
    if (nextToken) {
      return apiFetch<T>(input, init, { ...options, _retriedAfterRefresh: true });
    }
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    const field =
      data && typeof data === 'object' && 'field' in data && typeof (data as { field: unknown }).field === 'string'
        ? (data as { field: string }).field
        : undefined;
    const code =
      data && typeof data === 'object' && 'code' in data && typeof (data as { code: unknown }).code === 'string'
        ? (data as { code: string }).code
        : undefined;
    const err = new Error(errMsg) as Error & { status?: number; field?: string; code?: string };
    err.status = res.status;
    if (field) err.field = field;
    if (code) err.code = code;
    throw err;
  }

  return data as T;
}
