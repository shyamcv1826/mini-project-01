import { auth } from './firebase.ts';

let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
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
  options: { requireAuth?: boolean } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const token = await getActiveBearerToken();

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  } else if (options.requireAuth !== false) {
    // Allow callers to explicitly pass requireAuth: false for public routes
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(input, { ...init, headers });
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
    const err = new Error(errMsg) as Error & { status?: number; field?: string };
    err.status = res.status;
    if (field) err.field = field;
    throw err;
  }

  return data as T;
}
