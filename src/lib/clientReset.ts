const ACTIVE_USER_MARKER_KEY = 'medibridge_active_user_marker';

export function markActiveClientUser(userId: number | string): void {
  try {
    window.localStorage.setItem(ACTIVE_USER_MARKER_KEY, String(userId));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function hasActiveClientUserMarker(): boolean {
  try {
    return Boolean(window.localStorage.getItem(ACTIVE_USER_MARKER_KEY));
  } catch {
    return false;
  }
}

export function clearActiveClientUserMarker(): void {
  try {
    window.localStorage.removeItem(ACTIVE_USER_MARKER_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Clears cached MediBridge/Firebase browser auth state (localStorage, sessionStorage,
 * accessible cookies, and Firebase IndexedDB databases) when a backend account no longer exists.
 */
export async function clearClientAuthState(): Promise<void> {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith('medibridge') ||
        key.startsWith('mb_') ||
        key.startsWith('firebase:')
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage restrictions
  }

  try {
    window.sessionStorage.clear();
  } catch {
    // Ignore
  }

  // Expire accessible non-HttpOnly cookies scoped to this origin
  try {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const raw of cookies) {
      const name = raw.split('=')[0]?.trim();
      if (!name) continue;
      document.cookie = `${encodeURIComponent(name)}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  } catch {
    // Ignore
  }

  // Remove Firebase Auth IndexedDB cache so stale sessions cannot auto-restore
  try {
    if (typeof window.indexedDB !== 'undefined' && typeof window.indexedDB.deleteDatabase === 'function') {
      const dbNames = ['firebaseLocalStorageDb', 'firebase-heartbeat-database'];
      if (typeof window.indexedDB.databases === 'function') {
        const existing = await window.indexedDB.databases().catch(() => []);
        for (const info of existing) {
          if (info.name && /firebase|medibridge/i.test(info.name) && !dbNames.includes(info.name)) {
            dbNames.push(info.name);
          }
        }
      }
      await Promise.all(
        dbNames.map(
          (name) =>
            new Promise<void>((resolve) => {
              const timer = window.setTimeout(resolve, 600);
              const done = () => {
                window.clearTimeout(timer);
                resolve();
              };
              try {
                const req = window.indexedDB.deleteDatabase(name);
                req.onsuccess = done;
                req.onerror = done;
                req.onblocked = done;
              } catch {
                done();
              }
            }),
        ),
      );
    }
  } catch {
    // Ignore IndexedDB errors
  }
}
