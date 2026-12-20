export type AlarmTone = 'calm' | 'pulse' | 'bell';

export interface NotificationPrefs {
  soundEnabled: boolean;
  tone: AlarmTone;
  snoozeMinutes: number;
  quietHoursEnabled: boolean;
  quietStart: string; // HH:mm
  quietEnd: string;   // HH:mm
}

export interface PrivacyPrefs {
  storeSearchHistory: boolean;
  analyticsOptIn: boolean;
  blurSensitivePreviews: boolean;
}

const NOTIF_PREFS_KEY = 'medibridge_notif_prefs_v1';
const PRIVACY_PREFS_KEY = 'medibridge_privacy_prefs_v1';
const RECENT_SEARCHES_KEY = 'medibridge_recent_searches_v1';

export const DEFAULT_NOTIF_PREFS: NotificationPrefs = {
  soundEnabled: true,
  tone: 'calm',
  snoozeMinutes: 10,
  quietHoursEnabled: false,
  quietStart: '22:30',
  quietEnd: '06:30',
};

export const DEFAULT_PRIVACY_PREFS: PrivacyPrefs = {
  storeSearchHistory: true,
  analyticsOptIn: false,
  blurSensitivePreviews: false,
};

export function loadNotifPrefs(): NotificationPrefs {
  if (typeof window === 'undefined') return DEFAULT_NOTIF_PREFS;
  try {
    const raw = window.localStorage.getItem(NOTIF_PREFS_KEY);
    if (!raw) return DEFAULT_NOTIF_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      tone: parsed.tone === 'pulse' || parsed.tone === 'bell' || parsed.tone === 'calm' ? parsed.tone : 'calm',
      snoozeMinutes: [5, 10, 15, 30].includes(Number(parsed.snoozeMinutes)) ? Number(parsed.snoozeMinutes) : 10,
      quietHoursEnabled: Boolean(parsed.quietHoursEnabled),
      quietStart: typeof parsed.quietStart === 'string' && /^\d{2}:\d{2}$/.test(parsed.quietStart) ? parsed.quietStart : '22:30',
      quietEnd: typeof parsed.quietEnd === 'string' && /^\d{2}:\d{2}$/.test(parsed.quietEnd) ? parsed.quietEnd : '06:30',
    };
  } catch {
    return DEFAULT_NOTIF_PREFS;
  }
}

export function saveNotifPrefs(prefs: NotificationPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage error
  }
}

export function loadPrivacyPrefs(): PrivacyPrefs {
  if (typeof window === 'undefined') return DEFAULT_PRIVACY_PREFS;
  try {
    const raw = window.localStorage.getItem(PRIVACY_PREFS_KEY);
    if (!raw) return DEFAULT_PRIVACY_PREFS;
    const parsed = JSON.parse(raw) as Partial<PrivacyPrefs>;
    return {
      storeSearchHistory: typeof parsed.storeSearchHistory === 'boolean' ? parsed.storeSearchHistory : true,
      analyticsOptIn: Boolean(parsed.analyticsOptIn),
      blurSensitivePreviews: Boolean(parsed.blurSensitivePreviews),
    };
  } catch {
    return DEFAULT_PRIVACY_PREFS;
  }
}

export function savePrivacyPrefs(prefs: PrivacyPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRIVACY_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage error
  }
}

export function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((v): v is string => typeof v === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function saveRecentSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed || typeof window === 'undefined') return loadRecentSearches();
  const current = loadRecentSearches();
  const next = [trimmed, ...current.filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}

export function clearRecentSearches(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Ignore storage error
  }
}

export function isWithinQuietHours(hhmm: string, start: string, end: string): boolean {
  if (start === end) return false;
  if (start < end) {
    return hhmm >= start && hhmm < end;
  }
  // Overnight span (e.g., 22:30 -> 06:30)
  return hhmm >= start || hhmm < end;
}
