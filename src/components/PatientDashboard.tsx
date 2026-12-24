import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  Search,
  Package,
  FileText,
  History,
  LogOut,
  Plus,
  Bell,
  BellRing,
  BellOff,
  AlertTriangle,
  Check,
  SkipForward,
  Clock,
  ShieldAlert,
  ArrowUpRight,
  Trash2,
  Pencil,
  Menu,
  X,
  CheckCircle2,
  XCircle,
  Hourglass,
  Eye,
  Pill,
  CalendarX2,
  BookmarkPlus,
  BookmarkCheck,
  LayoutGrid,
  List,
  ShieldCheck,
  Settings,
  FileScan,
  Lock,
  HeartPulse,
  RefreshCw,
  FolderHeart,
  Activity,
  Upload,
} from 'lucide-react';
import type {
  AppUser,
  DashboardTemplate,
  DoseLog,
  Medicine,
  OrderRedirectLog,
  Prescription,
  Reminder,
  SavedMedicineSearch,
  StockLog,
} from '../types.ts';
import { apiFetch, getSessionToken } from '../lib/api.ts';
import { auth } from '../lib/firebase.ts';
import {
  compressImageForScan,
  fetchWithTimeoutAndRetry,
  formatBytes,
} from '../lib/imageCompression.ts';
import { PHARMACY_PARTNERS } from '../lib/pharmacies.ts';
import {
  formatCountdown,
  getLocalDateISO,
  getLocalHHMM,
  getMinutesFromMidnight,
  startAlarmSound,
  stopAlarmSound,
  unlockAudioContext,
} from '../lib/alarm.ts';
import {
  checkImageClarity,
  DASHBOARD_TEMPLATES,
  getDosageLimitStatus,
  getExpiryStatus,
  loadSavedTemplate,
  saveTemplateLocal,
  type ExpiryState,
} from '../lib/safety.ts';
import { getMedicineConditions, getPlainDosageLimit } from '../lib/medicineInfo.ts';
import { matchMedicines } from '../lib/medicineMatcher.ts';
import {
  clearRecentSearches,
  isWithinQuietHours,
  loadNotifPrefs,
  loadPrivacyPrefs,
  loadRecentSearches,
  saveNotifPrefs,
  savePrivacyPrefs,
  saveRecentSearch,
  type NotificationPrefs,
  type PrivacyPrefs,
} from '../lib/preferences.ts';
import { formatTemplate, useLanguage } from '../lib/i18n.ts';
import {
  formatDateShort,
  formatDateTimeShort,
  formatFrequency,
  formatMealRelation,
  formatTime12h,
  getTodayISO,
} from '../lib/utils.ts';
import { MedicineImage } from './MedicineImage.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { PharmacyOrderDrawer, type OrderTarget } from './PharmacyOrderDrawer.tsx';
import { PrescriptionGateModal } from './PrescriptionGateModal.tsx';
import { AddReminderModal } from './AddReminderModal.tsx';
import { DoseAlarmModal, type ActiveAlarm } from './DoseAlarmModal.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { SettingsHub } from './SettingsHub.tsx';
import { AdherenceChart } from './AdherenceChart.tsx';
import { DoseActivityBarChart, CategoryDonutChart, type CategorySlice } from './MediStockCharts.tsx';
import { SearchScanPanel, type RxScanResult, type TabletScanResult } from './SearchScanPanel.tsx';
import { HealthRecordsPanel } from './HealthRecordsPanel.tsx';

type PatientTab = 'schedule' | 'search' | 'stock' | 'prescriptions' | 'records' | 'adherence' | 'orders' | 'settings';
type ExpiryFilter = 'ALL' | 'EXPIRED' | 'EXPIRING_SOON' | 'VALID';

interface PatientDashboardProps {
  user: AppUser;
  onUserUpdated: (user: AppUser) => void;
  onSignOut: () => void;
}

const SYMPTOM_CHIPS = ['fever', 'migraine', 'allergy', 'acidity', 'cough', 'asthma', 'diabetes', 'bacterial infection'];
const QUICK_SYMPTOMS = ['fever', 'migraine', 'allergy', 'cough', 'acidity'];
const TRIGGERED_STORAGE_KEY = 'medibridge_triggered_alarms_v1';
const SNOOZE_STORAGE_KEY = 'medibridge_snoozed_alarms_v1';
const CUSTOM_MED_PHOTOS_KEY = 'medibridge_custom_med_photos_v1';
const SNOOZE_MINUTES = 15;

interface SnoozeEntry {
  reminderId: number;
  scheduledDate: string;
  scheduledTime: string;
  triggerAt: number;
}

function getTriggeredStorageKey(userId: number): string {
  return `${TRIGGERED_STORAGE_KEY}_${userId}`;
}

function getSnoozeStorageKey(userId: number): string {
  return `${SNOOZE_STORAGE_KEY}_${userId}`;
}

function loadTriggeredSet(userId: number): Set<string> {
  if (typeof window === 'undefined') return new Set();
  const today = getLocalDateISO();
  try {
    const raw = window.localStorage.getItem(getTriggeredStorageKey(userId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(
      arr.filter((v): v is string => typeof v === 'string' && v.includes(`__${today}__`)),
    );
  } catch {
    return new Set();
  }
}

function saveTriggeredSet(userId: number, set: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const today = getLocalDateISO();
    const recent = Array.from(set)
      .filter((k) => k.includes(`__${today}__`))
      .slice(-200);
    window.localStorage.setItem(getTriggeredStorageKey(userId), JSON.stringify(recent));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSnoozeMap(userId: number): Map<string, SnoozeEntry> {
  const map = new Map<string, SnoozeEntry>();
  if (typeof window === 'undefined') return map;
  const today = getLocalDateISO();
  try {
    const raw = window.localStorage.getItem(getSnoozeStorageKey(userId));
    if (!raw) return map;
    const obj = JSON.parse(raw) as Record<string, SnoozeEntry>;
    if (!obj || typeof obj !== 'object') return map;
    for (const [k, entry] of Object.entries(obj)) {
      if (
        entry &&
        typeof entry.reminderId === 'number' &&
        typeof entry.scheduledTime === 'string' &&
        typeof entry.triggerAt === 'number' &&
        Number.isFinite(entry.triggerAt) &&
        (!entry.scheduledDate || entry.scheduledDate === today)
      ) {
        map.set(k, {
          reminderId: entry.reminderId,
          scheduledDate: entry.scheduledDate || today,
          scheduledTime: entry.scheduledTime,
          triggerAt: entry.triggerAt,
        });
      }
    }
  } catch {
    // Ignore corrupted cache
  }
  return map;
}

function saveSnoozeMap(userId: number, map: Map<string, SnoozeEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, SnoozeEntry> = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    window.localStorage.setItem(getSnoozeStorageKey(userId), JSON.stringify(obj));
  } catch {
    // Ignore storage quota errors
  }
}

function loadCustomMedPhotos(): Record<number, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CUSTOM_MED_PHOTOS_KEY);
    return raw ? (JSON.parse(raw) as Record<number, string>) : {};
  } catch {
    return {};
  }
}

function AdherenceRing({ percent, hasData }: { percent: number; hasData: boolean }) {
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const clamped = hasData ? Math.max(0, Math.min(100, percent)) : 0;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
      <svg className="h-12 w-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="4.5" />
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          stroke="#0D9488"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <span className="absolute font-mono text-[10px] font-bold text-slate-900 tabular-nums">
        {hasData ? `${Math.round(clamped)}%` : '—'}
      </span>
    </div>
  );
}

export function PatientDashboard({ user, onUserUpdated, onSignOut }: PatientDashboardProps) {
  const { language, t, setLanguage } = useLanguage();
  const [tab, setTab] = useState<PatientTab>('schedule');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Dashboard template persisted in localStorage + user profile
  const [template, setTemplate] = useState<DashboardTemplate>(() => {
    const profTpl = user.patientProfile?.dashboardTemplate;
    if (profTpl === 'clinical' || profTpl === 'compact' || profTpl === 'focus') return profTpl;
    return loadSavedTemplate();
  });

  const handleTemplateChange = (next: DashboardTemplate) => {
    setTemplate(next);
    saveTemplateLocal(next);
    void apiFetch<{ user: AppUser }>('/api/patient/profile', {
      method: 'PATCH',
      body: JSON.stringify({ dashboardTemplate: next }),
    })
      .then((res) => {
        if (res.user) onUserUpdated(res.user);
      })
      .catch(() => {
        // Local storage persists template offline
      });
  };

  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [doseLogs, setDoseLogs] = useState<DoseLog[]>([]);
  const [stockLogs, setStockLogs] = useState<StockLog[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [allMedicines, setAllMedicines] = useState<Medicine[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [orderLogs, setOrderLogs] = useState<OrderRedirectLog[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedMedicineSearch[]>([]);
  const [customPhotos, setCustomPhotos] = useState<Record<number, string>>(() => loadCustomMedPhotos());

  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Search & filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [quickSymptomInput, setQuickSymptomInput] = useState('');
  const [rxFilter, setRxFilter] = useState<'all' | 'otc' | 'rx'>('all');
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilter>('ALL');
  const [searchLoading, setSearchLoading] = useState(false);
  const [savingSearch, setSavingSearch] = useState(false);

  // Settings Hub preferences (persisted in localStorage)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => loadNotifPrefs());
  const [privacyPrefs, setPrivacyPrefs] = useState<PrivacyPrefs>(() => loadPrivacyPrefs());
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [sidebarAvatarError, setSidebarAvatarError] = useState(false);

  // Photo scan & real-prescription verification gate state
  const [scanningTablet, setScanningTablet] = useState(false);
  const [scanningRx, setScanningRx] = useState(false);
  const [rxScanResult, setRxScanResult] = useState<RxScanResult | null>(null);
  const [tabletScanResult, setTabletScanResult] = useState<TabletScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const rxInputTriggerRef = useRef<HTMLInputElement>(null);

  // Delete confirmation & Rx verification loading state
  const [deleteConfirmRx, setDeleteConfirmRx] = useState<Prescription | null>(null);
  const [deleteConfirmOrder, setDeleteConfirmOrder] = useState<OrderRedirectLog | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);
  const [verifyingRxId, setVerifyingRxId] = useState<number | null>(null);

  // Add Prescription workflow state
  const [showAddRxForm, setShowAddRxForm] = useState(false);
  const [rxFormTitle, setRxFormTitle] = useState('');
  const [rxFormDoctor, setRxFormDoctor] = useState('');
  const [rxFormDate, setRxFormDate] = useState(() => getTodayISO());
  const [rxFormNotes, setRxFormNotes] = useState('');
  const [rxFormFile, setRxFormFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    dataUrl: string;
  } | null>(null);
  const [rxFormError, setRxFormError] = useState<string | null>(null);
  const [rxFormSaving, setRxFormSaving] = useState(false);
  const addRxFileRef = useRef<HTMLInputElement>(null);

  // Persistent adherence history state
  const [adherenceHistory, setAdherenceHistory] = useState<DoseLog[]>([]);
  const [adherenceSummary, setAdherenceSummary] = useState<{
    total: number;
    taken: number;
    skipped: number;
    snoozed: number;
    adherenceRate: number;
  }>({ total: 0, taken: 0, skipped: 0, snoozed: 0, adherenceRate: 0 });
  const [adherenceLoading, setAdherenceLoading] = useState(false);
  const [adherenceFilter, setAdherenceFilter] = useState<'ALL' | 'TAKEN' | 'SKIPPED' | 'SNOOZED'>('ALL');

  const fetchAdherenceHistory = useCallback(async () => {
    setAdherenceLoading(true);
    try {
      const res = await apiFetch<{
        logs: DoseLog[];
        summary: { total: number; taken: number; skipped: number; snoozed: number; adherenceRate: number };
      }>('/api/adherence/history');
      setAdherenceHistory(res.logs || []);
      if (res.summary) setAdherenceSummary(res.summary);
    } catch {
      // Non-fatal
    } finally {
      setAdherenceLoading(false);
    }
  }, []);

  const handleAddPrescriptionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setRxFormError(null);
    if (!rxFormTitle.trim() && !rxFormFile) {
      setRxFormError('Enter a prescription title/medicine name or attach a prescription file.');
      return;
    }
    setRxFormSaving(true);
    try {
      const res = await apiFetch<{ prescription: Prescription }>('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          title: rxFormTitle.trim(),
          medicineNameSnapshot: rxFormTitle.trim() || undefined,
          doctorName: rxFormDoctor.trim() || undefined,
          prescriptionDate: rxFormDate || undefined,
          notes: rxFormNotes.trim() || undefined,
          fileName: rxFormFile?.name,
          fileMimeType: rxFormFile?.mimeType,
          fileSize: rxFormFile?.size,
          fileDataUrl: rxFormFile?.dataUrl,
        }),
      });
      setPrescriptions((prev) => [res.prescription, ...prev]);
      setRxFormTitle('');
      setRxFormDoctor('');
      setRxFormDate(getTodayISO());
      setRxFormNotes('');
      setRxFormFile(null);
      setShowAddRxForm(false);
      showToast('Prescription saved.');
    } catch (err) {
      setRxFormError(err instanceof Error ? err.message : 'Unable to save prescription.');
    } finally {
      setRxFormSaving(false);
    }
  };

  useEffect(() => {
    setSidebarAvatarError(false);
  }, [user.avatarUrl]);

  const handleNotifPrefsChange = useCallback((next: NotificationPrefs) => {
    setNotifPrefs(next);
    saveNotifPrefs(next);
  }, []);

  const handlePrivacyPrefsChange = useCallback((next: PrivacyPrefs) => {
    setPrivacyPrefs(next);
    savePrivacyPrefs(next);
  }, []);

  const activeSnoozeMinutes = notifPrefs.snoozeMinutes || SNOOZE_MINUTES;

  // Over-limit dose confirmation modal state
  const [overLimitConfirm, setOverLimitConfirm] = useState<{
    reminder: Reminder;
    scheduledTime: string;
    nextUnits: number;
    maxUnits: number;
  } | null>(null);

  // Local clock tick (updates every 15s)
  const [nowDate, setNowDate] = useState<Date>(() => new Date());

  // Push Notification permission state
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [notifDismissed, setNotifDismissed] = useState(false);

  // Active in-app alarm state & persistent tracking refs
  const [activeAlarm, setActiveAlarm] = useState<ActiveAlarm | null>(null);
  const triggeredKeysRef = useRef<Set<string>>(loadTriggeredSet(user.id));
  const snoozeQueueRef = useRef<Map<string, SnoozeEntry>>(loadSnoozeMap(user.id));
  const remindersRef = useRef<Reminder[]>([]);
  const doseLogsRef = useRef<DoseLog[]>([]);
  const swActionHandledRef = useRef<string | null>(null);

  useEffect(() => {
    triggeredKeysRef.current = loadTriggeredSet(user.id);
    snoozeQueueRef.current = loadSnoozeMap(user.id);
  }, [user.id]);

  useEffect(() => {
    remindersRef.current = reminders;
  }, [reminders]);

  useEffect(() => {
    doseLogsRef.current = doseLogs;
  }, [doseLogs]);

  useEffect(() => {
    return () => {
      stopAlarmSound();
    };
  }, []);

  // Modals / Drawers
  const [orderTarget, setOrderTarget] = useState<OrderTarget | null>(null);

  const [addReminderOpen, setAddReminderOpen] = useState(false);
  const [editReminder, setEditReminder] = useState<Reminder | null>(null);
  const [prefillMedicine, setPrefillMedicine] = useState<Medicine | null>(null);
  const [draftMedicineName, setDraftMedicineName] = useState<string | null>(null);
  const [prefillRxId, setPrefillRxId] = useState<number | null>(null);

  const [rxGate, setRxGate] = useState<{
    medicine: Medicine;
    intent: 'order' | 'schedule';
  } | null>(null);

  const [previewRx, setPreviewRx] = useState<Prescription | null>(null);

  const todayISO = getTodayISO();
  const localeCode = language === 'hi' ? 'hi-IN' : language === 'kn' ? 'kn-IN' : 'en-US';
  const todayLabel = useMemo(
    () =>
      nowDate.toLocaleDateString(localeCode, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }),
    [nowDate, localeCode],
  );
  const firstName = useMemo(() => user.name.trim().split(/\s+/)[0] || 'Patient', [user.name]);

  const getGreeting = (hour: number) => {
    if (hour < 12) return t.greetingMorning;
    if (hour < 17) return t.greetingAfternoon;
    return t.greetingEvening;
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3400);
  }, []);

  const clearAlarmKeysForReminder = useCallback(
    (reminderId: number) => {
      const prefix = `${reminderId}__`;
      let triggeredChanged = false;
      for (const key of Array.from(triggeredKeysRef.current)) {
        if (key.startsWith(prefix)) {
          triggeredKeysRef.current.delete(key);
          triggeredChanged = true;
        }
      }
      if (triggeredChanged) saveTriggeredSet(user.id, triggeredKeysRef.current);

      let snoozeChanged = false;
      for (const [k, entry] of Array.from(snoozeQueueRef.current.entries())) {
        if (entry.reminderId === reminderId) {
          snoozeQueueRef.current.delete(k);
          snoozeChanged = true;
        }
      }
      if (snoozeChanged) saveSnoozeMap(user.id, snoozeQueueRef.current);
    },
    [user.id],
  );

  const sendBrowserNotification = useCallback(
    async (
      title: string,
      body: string,
      tag: string,
      meta?: {
        reminderId: number;
        scheduledDate: string;
        scheduledTime: string;
        snoozeMinutes: number;
      },
    ) => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      try {
        const baseOptions: NotificationOptions & {
          actions?: Array<{ action: string; title: string }>;
          renotify?: boolean;
        } = {
          body,
          tag,
          icon: '/images/medibridge-logo.jpg',
          badge: '/images/medibridge-logo.jpg',
          requireInteraction: true,
          renotify: true,
          data: meta ?? {},
        };
        if (meta && meta.reminderId > 0) {
          baseOptions.actions = [
            { action: 'snooze', title: `Snooze (${meta.snoozeMinutes} min)` },
            { action: 'taken', title: 'Mark Taken' },
          ];
        }
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && 'showNotification' in reg) {
            await reg.showNotification(title, baseOptions);
            return;
          }
        }
        new Notification(title, { body, tag, icon: '/images/medibridge-logo.jpg' });
      } catch {
        // Safe fallback
      }
    },
    [],
  );

  const fireAlarm = useCallback(
    (reminder: Reminder, scheduledTime: string, key: string, isTest = false) => {
      const localDate = getLocalDateISO();
      const takenSlotsToday = doseLogsRef.current.filter(
        (l) =>
          l.reminderId === reminder.id &&
          l.scheduledDate === localDate &&
          l.status === 'TAKEN',
      ).length;
      const inQuietHours =
        !isTest &&
        notifPrefs.quietHoursEnabled &&
        isWithinQuietHours(getLocalHHMM(), notifPrefs.quietStart, notifPrefs.quietEnd);
      if (notifPrefs.soundEnabled && !inQuietHours) {
        startAlarmSound(notifPrefs.tone);
      }
      setActiveAlarm({ key, isTest, reminder, scheduledTime, takenSlotsToday });
      const title = isTest
        ? `Test Reminder: ${reminder.medicineName}`
        : `Time for ${reminder.medicineName}`;
      const body = `${reminder.dosage} · Take ${reminder.doseCount} ${
        reminder.doseCount === 1 ? 'unit' : 'units'
      } (${formatMealRelation(reminder.mealRelation)})`;
      void sendBrowserNotification(
        title,
        body,
        `medibridge-${key}`,
        isTest || reminder.id <= 0
          ? undefined
          : {
              reminderId: reminder.id,
              scheduledDate: localDate,
              scheduledTime,
              snoozeMinutes: activeSnoozeMinutes,
            },
      );
    },
    [sendBrowserNotification, notifPrefs, activeSnoozeMinutes],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const currentDay = getTodayISO();
      const [remRes, medRes, rxRes, ordRes, savedRes] = await Promise.all([
        apiFetch<{ reminders: Reminder[]; doseLogs: DoseLog[]; stockLogs: StockLog[] }>(
          `/api/reminders?date=${currentDay}`,
        ),
        apiFetch<{ medicines: Medicine[] }>('/api/medicines', {}, { requireAuth: false }),
        apiFetch<{ prescriptions: Prescription[] }>('/api/prescriptions'),
        apiFetch<{ logs: OrderRedirectLog[] }>('/api/order-logs'),
        apiFetch<{ searches: SavedMedicineSearch[] }>('/api/saved-searches'),
      ]);
      setReminders(remRes.reminders);
      setDoseLogs(remRes.doseLogs);
      setStockLogs(remRes.stockLogs);
      setMedicines(medRes.medicines);
      setAllMedicines(medRes.medicines);
      setPrescriptions(rxRes.prescriptions);
      setOrderLogs(ordRes.logs);
      setSavedSearches(savedRes.searches);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to load your health workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Live Admin -> Patient synchronization via SSE + focus/visibility refresh + light polling fallback
  useEffect(() => {
    let active = true;
    const refreshLiveData = async () => {
      if (!active) return;
      try {
        const [medRes, rxRes, ordRes] = await Promise.all([
          apiFetch<{ medicines: Medicine[] }>('/api/medicines', {}, { requireAuth: false }),
          apiFetch<{ prescriptions: Prescription[] }>('/api/prescriptions'),
          apiFetch<{ logs: OrderRedirectLog[] }>('/api/order-logs'),
        ]);
        if (!active) return;
        setMedicines(medRes.medicines);
        setAllMedicines(medRes.medicines);
        setPrescriptions(rxRes.prescriptions);
        setOrderLogs(ordRes.logs);
      } catch {
        // Silent background refresh
      }
    };

    const handleFocus = () => {
      void refreshLiveData();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshLiveData();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    const token = getSessionToken();
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      const sseUrl = token ? `/api/events?token=${encodeURIComponent(token)}` : '/api/events';
      es = new EventSource(sseUrl, { withCredentials: true });
      es.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data) as { type?: string };
          if (
            parsed.type === 'medicine_updated' ||
            parsed.type === 'order_updated' ||
            parsed.type === 'prescription_updated' ||
            parsed.type === 'customer_updated'
          ) {
            void refreshLiveData();
          }
        } catch {
          // Ignore malformed keep-alive
        }
      };
    }

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshLiveData();
      }
    }, 15_000);

    return () => {
      active = false;
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(pollTimer);
      es?.close();
    };
  }, []);

  // Re-fetch live PostgreSQL views when navigating between Search, Prescriptions, or Orders
  useEffect(() => {
    if (tab === 'orders') {
      apiFetch<{ logs: OrderRedirectLog[] }>('/api/order-logs')
        .then((res) => setOrderLogs(res.logs))
        .catch(() => {});
    } else if (tab === 'prescriptions') {
      apiFetch<{ prescriptions: Prescription[] }>('/api/prescriptions')
        .then((res) => setPrescriptions(res.prescriptions))
        .catch(() => {});
    } else if (tab === 'adherence') {
      void fetchAdherenceHistory();
    } else if (tab === 'search') {
      apiFetch<{ medicines: Medicine[] }>('/api/medicines', {}, { requireAuth: false })
        .then((res) => {
          setMedicines(res.medicines);
          setAllMedicines(res.medicines);
        })
        .catch(() => {});
    }
  }, [tab, fetchAdherenceHistory]);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  // Keep AudioContext unlocked across repeated user gestures and tab resumes
  useEffect(() => {
    const handleGesture = () => unlockAudioContext();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        unlockAudioContext();
      }
    };
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('keydown', handleGesture);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // 5-second local-time scheduler checking persisted snoozes and exact HH:mm slots (zero UTC drift)
  useEffect(() => {
    const tick = () => {
      const current = new Date();
      setNowDate(current);

      const currentDateISO = getLocalDateISO(current);
      const currentHHMM = getLocalHHMM(current);
      const currentMs = current.getTime();
      const list = remindersRef.current;
      const logs = doseLogsRef.current;

      // 1) Check persisted snooze queue first so snoozed alarms re-fire even after the original HH:MM minute passed
      for (const [snoozeKey, entry] of Array.from(snoozeQueueRef.current.entries())) {
        if (entry.scheduledDate && entry.scheduledDate !== currentDateISO) {
          snoozeQueueRef.current.delete(snoozeKey);
          saveSnoozeMap(user.id, snoozeQueueRef.current);
          continue;
        }
        if (currentMs >= entry.triggerAt) {
          snoozeQueueRef.current.delete(snoozeKey);
          saveSnoozeMap(user.id, snoozeQueueRef.current);
          const rem = list.find((r) => r.id === entry.reminderId && r.active);
          if (rem) {
            const alreadyDone = logs.some(
              (l) =>
                l.reminderId === rem.id &&
                l.scheduledDate === currentDateISO &&
                l.scheduledTime === entry.scheduledTime &&
                (l.status === 'TAKEN' || l.status === 'SKIPPED'),
            );
            if (!alreadyDone) {
              fireAlarm(rem, entry.scheduledTime, `${snoozeKey}-snoozed-${currentMs}`);
              return;
            }
          }
        }
      }

      // 2) Check scheduled HH:mm slots in local browser time
      for (const rem of list) {
        if (!rem.active) continue;
        if (rem.startDate && currentDateISO < rem.startDate) continue;
        if (rem.endDate && currentDateISO > rem.endDate) continue;

        for (const slotTime of rem.scheduledTimes) {
          if (slotTime !== currentHHMM) continue;
          const triggerKey = `${rem.id}__${currentDateISO}__${slotTime}`;
          if (triggeredKeysRef.current.has(triggerKey)) continue;
          if (snoozeQueueRef.current.has(triggerKey)) continue;

          const existingLog = logs.find(
            (l) =>
              l.reminderId === rem.id &&
              l.scheduledDate === currentDateISO &&
              l.scheduledTime === slotTime,
          );
          if (existingLog && (existingLog.status === 'TAKEN' || existingLog.status === 'SKIPPED')) {
            triggeredKeysRef.current.add(triggerKey);
            saveTriggeredSet(user.id, triggeredKeysRef.current);
            continue;
          }

          triggeredKeysRef.current.add(triggerKey);
          saveTriggeredSet(user.id, triggeredKeysRef.current);
          fireAlarm(rem, slotTime, triggerKey);
          return;
        }
      }
    };

    tick();
    const interval = window.setInterval(tick, 5000);
    return () => window.clearInterval(interval);
  }, [fireAlarm, user.id]);

  // Live search medicines from backend
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (rxFilter !== 'all') params.set('rx', rxFilter);
        const res = await apiFetch<{ medicines: Medicine[] }>(
          `/api/medicines?${params.toString()}`,
          {},
          { requireAuth: false },
        );
        if (active) {
          setMedicines(res.medicines);
          const trimmed = searchQuery.trim();
          if (trimmed.length >= 2 && privacyPrefs.storeSearchHistory) {
            setRecentSearches(saveRecentSearch(trimmed));
          }
        }
      } catch {
        // Keep last good list
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, rxFilter, privacyPrefs.storeSearchHistory]);

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        reject(new Error('Please select a JPEG, PNG, or WebP photo.'));
        return;
      }
      if (file.size > 3_500_000) {
        reject(new Error('Photo must be smaller than 3.5 MB.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Unable to read image file.'));
      };
      reader.onerror = () => reject(new Error('Unable to read image file.'));
      reader.readAsDataURL(file);
    });

  const postScanWithCompression = async <T,>(url: string, dataUrl: string): Promise<T> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const sessionToken = getSessionToken();
    if (sessionToken) {
      headers['Authorization'] = `Bearer ${sessionToken}`;
    } else if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      headers['Authorization'] = `Bearer ${idToken}`;
    }
    const response = await fetchWithTimeoutAndRetry(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ imageDataUrl: dataUrl }),
      },
      { timeoutMs: 25000, retries: 1 },
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((data as { error?: string }).error || `Scan failed (HTTP ${response.status}).`);
    }
    return data as T;
  };

  const handleScanTabletPhoto = async (file: File) => {
    setScanError(null);
    setTabletScanResult(null);
    setScanningTablet(true);
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Please select a JPEG, PNG, or WebP photo.');
      }
      const compressed = await compressImageForScan(file, { maxDimension: 1280, maxBytes: 420 * 1024 });
      const dataUrl = compressed.dataUrl;
      const compressedNote = compressed.wasCompressed
        ? `Optimized for fast scan: ${formatBytes(compressed.originalBytes)} → ${formatBytes(compressed.compressedBytes)}`
        : `Image size: ${formatBytes(compressed.originalBytes)}`;

      const clarity = await checkImageClarity(dataUrl);
      if (!clarity.isClear) {
        setTabletScanResult({
          isClearlyReadable: false,
          isMedicinePhoto: false,
          medicineName: '',
          strength: '',
          activeIngredient: '',
          searchQuery: '',
          summary: `Photo is ${clarity.reason.replace('_', ' ')} (not clearly visible). Please upload a sharper, brighter close-up of the tablet strip.`,
          previewUrl: dataUrl,
          compressedNote,
        });
        return;
      }
      const res = await postScanWithCompression<TabletScanResult>('/api/scan/tablet', dataUrl);

      // Cross-check against the FULL loaded master catalogue client-side too so OCR never falsely returns "not found"
      const combinedOcr = [res.searchQuery, res.medicineName, res.activeIngredient, res.strength]
        .filter(Boolean)
        .join(' ')
        .trim();
      const serverCandidates = res.matchedCandidates ?? [];
      const localMatches =
        allMedicines.length > 0 && combinedOcr
          ? matchMedicines(combinedOcr, allMedicines, { minScore: 28, maxResults: 5 })
          : [];

      const mergedCandidates =
        serverCandidates.length > 0
          ? serverCandidates
          : localMatches.map((m) => ({
              id: m.medicine.id,
              name: m.medicine.name,
              strength: m.medicine.strength,
              confidence: m.confidence,
              score: m.score,
              matchedBy: m.matchedBy,
            }));

      setTabletScanResult({
        ...res,
        matchedCandidates: mergedCandidates,
        previewUrl: dataUrl,
        compressedNote,
      });

      if (res.isClearlyReadable && res.isMedicinePhoto) {
        const best = mergedCandidates[0];
        if (best) {
          setRxFilter('all');
          setSearchQuery(best.name);
          const matchedObjects = mergedCandidates
            .map((c) => allMedicines.find((m) => m.id === c.id))
            .filter((m): m is Medicine => Boolean(m));
          if (matchedObjects.length > 0) {
            setMedicines(matchedObjects);
          }
          showToast(
            best.confidence === 'high'
              ? `Matched medicine: ${best.name}`
              : `Possible match found — please confirm: ${best.name}`,
          );
        } else if (res.searchQuery || res.medicineName || res.activeIngredient) {
          const fallbackQuery = (res.searchQuery || res.medicineName || res.activeIngredient).trim();
          setRxFilter('all');
          setSearchQuery(fallbackQuery);
          showToast(`Detected medicine: ${fallbackQuery}`);
        }
      }
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Unable to scan tablet photo. Please try a compressed image under 500 KB.',
      );
    } finally {
      setScanningTablet(false);
    }
  };

  const handleScanPrescriptionPhoto = async (file: File) => {
    setScanError(null);
    setRxScanResult(null);
    setScanningRx(true);
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Please select a JPEG, PNG, or WebP photo.');
      }
      const compressed = await compressImageForScan(file, { maxDimension: 1400, maxBytes: 480 * 1024 });
      const dataUrl = compressed.dataUrl;
      const compressedNote = compressed.wasCompressed
        ? `Optimized for fast verification: ${formatBytes(compressed.originalBytes)} → ${formatBytes(compressed.compressedBytes)}`
        : `Image size: ${formatBytes(compressed.originalBytes)}`;

      const clarity = await checkImageClarity(dataUrl);
      if (!clarity.isClear) {
        setRxScanResult({
          verified: false,
          isRealPrescription: false,
          isClearlyReadable: false,
          detectedMedicines: [],
          summary: '',
          warningReason:
            'Image is blurry, low-resolution, or not clearly visible. Restricted (Rx) medicine details remain blocked — please re-upload a clear photo.',
          previewUrl: dataUrl,
          compressedNote,
        });
        return;
      }
      const res = await postScanWithCompression<RxScanResult>('/api/scan/prescription', dataUrl);
      setRxScanResult({ ...res, previewUrl: dataUrl, compressedNote });
      if (res.verified) {
        showToast('Prescription verified — ready to order Rx medicines.');
      } else {
        showToast('Prescription not verified — you can still browse medicine details.');
      }
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Unable to verify prescription photo. Please try a compressed image under 500 KB.',
      );
    } finally {
      setScanningRx(false);
    }
  };

  const handleConfirmDeleteRx = async () => {
    if (!deleteConfirmRx) return;
    setDeletingItem(true);
    try {
      await apiFetch(`/api/prescriptions/${deleteConfirmRx.id}`, { method: 'DELETE' });
      setPrescriptions((prev) => prev.filter((p) => p.id !== deleteConfirmRx.id));
      setReminders((prev) =>
        prev.map((r) => (r.prescriptionId === deleteConfirmRx.id ? { ...r, prescriptionId: null } : r)),
      );
      showToast('Prescription deleted.');
      setDeleteConfirmRx(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete prescription.');
    } finally {
      setDeletingItem(false);
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!deleteConfirmOrder) return;
    setDeletingItem(true);
    try {
      await apiFetch(`/api/order-logs/${deleteConfirmOrder.id}`, { method: 'DELETE' });
      setOrderLogs((prev) => prev.filter((o) => o.id !== deleteConfirmOrder.id));
      showToast('Order history entry deleted.');
      setDeleteConfirmOrder(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete order history item.');
    } finally {
      setDeletingItem(false);
    }
  };

  const handleClearLocalData = () => {
    clearRecentSearches();
    setRecentSearches([]);
    setCustomPhotos({});
    triggeredKeysRef.current = new Set();
    snoozeQueueRef.current = new Map();
    try {
      window.localStorage.removeItem(CUSTOM_MED_PHOTOS_KEY);
      window.localStorage.removeItem(getTriggeredStorageKey(user.id));
      window.localStorage.removeItem(getSnoozeStorageKey(user.id));
      window.sessionStorage.removeItem(TRIGGERED_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    showToast('Local browser cache cleared.');
  };

  const handleSaveCurrentSearch = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    setSavingSearch(true);
    try {
      const res = await apiFetch<{ search: SavedMedicineSearch; duplicate?: boolean }>(
        '/api/saved-searches',
        {
          method: 'POST',
          body: JSON.stringify({ query: trimmed }),
        },
      );
      if (!res.duplicate) {
        setSavedSearches((prev) => [res.search, ...prev]);
      }
      showToast(`${t.savedToWatchlist} "${trimmed}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save search.');
    } finally {
      setSavingSearch(false);
    }
  };

  const handleDeleteSavedSearch = async (id: number) => {
    try {
      await apiFetch(`/api/saved-searches/${id}`, { method: 'DELETE' });
      setSavedSearches((prev) => prev.filter((s) => s.id !== id));
    } catch {
      showToast('Could not remove saved search.');
    }
  };

  const enableNotifications = async () => {
    unlockAudioContext();
    if (!('Notification' in window)) {
      showToast('Browser notifications are not supported on this device.');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        showToast(t.alertsEnabled);
        void sendBrowserNotification(
          'MediBridge Alerts Active',
          'You will receive sound and push reminders when doses are due.',
          'medibridge-welcome',
        );
      } else if (result === 'denied') {
        showToast(t.alertsBlocked);
      }
    } catch {
      showToast('Browser blocked notification permission.');
    }
  };

  const handleTestAlarm = async () => {
    unlockAudioContext();
    if ('Notification' in window && Notification.permission === 'default') {
      try {
        const result = await Notification.requestPermission();
        setNotifPermission(result);
      } catch {
        // Continue with in-app alarm
      }
    }
    const sampleReminder: Reminder =
      reminders[0] ?? {
        id: 0,
        patientId: user.id,
        medicineId: null,
        prescriptionId: null,
        medicineName: 'Paracetamol 500mg (Demo)',
        dosage: '500 mg',
        dosageForm: 'Tablet',
        doseCount: 1,
        frequency: 'ONCE',
        scheduledTimes: [getLocalHHMM()],
        mealRelation: 'AFTER_FOOD',
        startDate: todayISO,
        endDate: null,
        expiryDate: null,
        maxDailyDosage: 'Max 4000 mg/day (4 tablets)',
        maxDailyDoses: 4,
        totalQuantity: 10,
        currentStock: 8,
        lowStockThreshold: 5,
        imageUrl: null,
        isRxRequired: false,
        active: true,
        createdAt: new Date().toISOString(),
      };
    fireAlarm(sampleReminder, getLocalHHMM(), `test-${Date.now()}`, true);
  };

  // Compute taken count per reminder today
  const takenSlotsByReminder = useMemo(() => {
    const map = new Map<number, number>();
    for (const log of doseLogs) {
      if (log.scheduledDate === todayISO && log.status === 'TAKEN') {
        map.set(log.reminderId, (map.get(log.reminderId) ?? 0) + 1);
      }
    }
    return map;
  }, [doseLogs, todayISO]);

  // Build today's chronological timeline slots
  const timelineSlots = useMemo(() => {
    const slots: Array<{
      key: string;
      reminder: Reminder;
      scheduledTime: string;
      log?: DoseLog;
      expiry: ReturnType<typeof getExpiryStatus>;
    }> = [];
    for (const r of reminders) {
      if (!r.active) continue;
      const expiry = getExpiryStatus(r.expiryDate, todayISO);
      for (const time of r.scheduledTimes) {
        const matchingLog = doseLogs.find(
          (l) => l.reminderId === r.id && l.scheduledTime === time && l.scheduledDate === todayISO,
        );
        slots.push({
          key: `${r.id}-${time}`,
          reminder: r,
          scheduledTime: time,
          log: matchingLog,
          expiry,
        });
      }
    }
    return slots.sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime));
  }, [reminders, doseLogs, todayISO]);

  const filteredTimelineSlots = useMemo(() => {
    if (expiryFilter === 'ALL') return timelineSlots;
    return timelineSlots.filter((s) => s.expiry.state === expiryFilter);
  }, [timelineSlots, expiryFilter]);

  const filteredInventory = useMemo(() => {
    if (expiryFilter === 'ALL') return reminders;
    return reminders.filter((r) => getExpiryStatus(r.expiryDate, todayISO).state === expiryFilter);
  }, [reminders, expiryFilter, todayISO]);

  const expiredReminders = useMemo(
    () => reminders.filter((r) => getExpiryStatus(r.expiryDate, todayISO).state === 'EXPIRED'),
    [reminders, todayISO],
  );
  const expiringSoonReminders = useMemo(
    () => reminders.filter((r) => getExpiryStatus(r.expiryDate, todayISO).state === 'EXPIRING_SOON'),
    [reminders, todayISO],
  );
  const totalExpiryAlerts = expiredReminders.length + expiringSoonReminders.length;

  const nowMinutes = useMemo(() => getMinutesFromMidnight(getLocalHHMM(nowDate)), [nowDate]);

  const nextDose = useMemo(() => {
    const pending = timelineSlots.filter(
      (s) => s.log?.status !== 'TAKEN' && s.log?.status !== 'SKIPPED',
    );
    const upcomingToday = pending.find((s) => getMinutesFromMidnight(s.scheduledTime) >= nowMinutes);
    if (upcomingToday) {
      const minsUntil = getMinutesFromMidnight(upcomingToday.scheduledTime) - nowMinutes;
      return {
        reminder: upcomingToday.reminder,
        scheduledTime: upcomingToday.scheduledTime,
        countdown: formatCountdown(minsUntil),
        isTomorrow: false,
      };
    }
    if (timelineSlots.length > 0) {
      const first = timelineSlots[0];
      const minsUntil = 24 * 60 - nowMinutes + getMinutesFromMidnight(first.scheduledTime);
      return {
        reminder: first.reminder,
        scheduledTime: first.scheduledTime,
        countdown: formatCountdown(minsUntil),
        isTomorrow: true,
      };
    }
    return null;
  }, [timelineSlots, nowMinutes]);

  const lowStockReminders = useMemo(
    () => reminders.filter((r) => r.currentStock <= r.lowStockThreshold),
    [reminders],
  );

  const takenCount = timelineSlots.filter((s) => s.log?.status === 'TAKEN').length;
  const activeRxCount = prescriptions.filter((p) => p.status === 'APPROVED').length;
  const adherencePercent =
    timelineSlots.length > 0 ? Math.round((takenCount / timelineSlots.length) * 100) : 0;

  const executeDoseAction = useCallback(
    async (
      reminder: Reminder,
      scheduledTime: string,
      status: 'TAKEN' | 'SKIPPED' | 'SNOOZED',
      options?: { scheduledDate?: string; snoozeMinutes?: number; triggerAt?: number },
    ) => {
      const targetDate = options?.scheduledDate || getLocalDateISO();
      const snoozeMins = options?.snoozeMinutes || activeSnoozeMinutes;
      const baseKey = `${reminder.id}__${targetDate}__${scheduledTime}`;
      const triggerAt = options?.triggerAt ?? Date.now() + snoozeMins * 60 * 1000;

      // Update local snooze persistence immediately so a reload never drops an active snooze
      if (status === 'SNOOZED') {
        snoozeQueueRef.current.set(baseKey, {
          reminderId: reminder.id,
          scheduledDate: targetDate,
          scheduledTime,
          triggerAt,
        });
        saveSnoozeMap(user.id, snoozeQueueRef.current);
      } else {
        if (snoozeQueueRef.current.delete(baseKey)) {
          saveSnoozeMap(user.id, snoozeQueueRef.current);
        }
      }

      try {
        const res = await apiFetch<{
          doseLog: DoseLog;
          reminder: Reminder;
          lowStockAlert: boolean;
        }>(`/api/reminders/${reminder.id}/dose`, {
          method: 'POST',
          body: JSON.stringify({
            status,
            scheduledDate: targetDate,
            scheduledTime,
            snoozeMinutes: snoozeMins,
            snoozeTriggerAt: status === 'SNOOZED' ? triggerAt : undefined,
          }),
        });

        setDoseLogs((prev) => {
          const filtered = prev.filter(
            (l) =>
              !(
                l.reminderId === reminder.id &&
                l.scheduledTime === scheduledTime &&
                l.scheduledDate === targetDate
              ),
          );
          return [...filtered, res.doseLog];
        });
        setReminders((prev) => prev.map((r) => (r.id === res.reminder.id ? res.reminder : r)));

        if (status === 'TAKEN') {
          showToast(
            res.lowStockAlert
              ? `${t.taken}: ${res.reminder.medicineName} (${res.reminder.currentStock} left — ${t.lowStockAlertTitle})`
              : `${t.taken}: ${res.reminder.medicineName} (${res.reminder.currentStock} left)`,
          );
        } else if (status === 'SNOOZED') {
          const dueAtLabel = new Date(triggerAt).toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
          });
          showToast(`${t.snoozed}: ${reminder.medicineName} (${snoozeMins} min · until ${dueAtLabel})`);
        } else {
          showToast(`${t.skipped}: ${reminder.medicineName}`);
        }

        const remRefresh = await apiFetch<{ stockLogs: StockLog[] }>(`/api/reminders?date=${targetDate}`);
        setStockLogs(remRefresh.stockLogs);
        void fetchAdherenceHistory();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to update dose.');
      }
    },
    [activeSnoozeMinutes, user.id, showToast, fetchAdherenceHistory, t.taken, t.lowStockAlertTitle, t.snoozed, t.skipped],
  );

  // Sync Service Worker notification actions (Snooze / Mark Taken) back to active tab & cold opens
  useEffect(() => {
    const applySwAction = (payload: {
      action?: string;
      reminderId?: number;
      scheduledDate?: string;
      scheduledTime?: string;
      snoozeMinutes?: number;
      triggerAt?: number;
    }) => {
      if (!payload || !payload.action || !payload.reminderId || !payload.scheduledTime) return;
      const actionKey = `${payload.action}:${payload.reminderId}:${payload.scheduledTime}:${payload.triggerAt ?? ''}`;
      if (swActionHandledRef.current === actionKey) return;
      swActionHandledRef.current = actionKey;

      stopAlarmSound();
      setActiveAlarm(null);

      const rem = remindersRef.current.find((r) => r.id === payload.reminderId);
      if (!rem) return;

      if (payload.action === 'snooze') {
        const mins = Number(payload.snoozeMinutes) || activeSnoozeMinutes;
        const triggerAt = Number(payload.triggerAt) || Date.now() + mins * 60 * 1000;
        void executeDoseAction(rem, payload.scheduledTime, 'SNOOZED', {
          scheduledDate: payload.scheduledDate || getLocalDateISO(),
          snoozeMinutes: mins,
          triggerAt,
        });
      } else if (payload.action === 'taken') {
        void executeDoseAction(rem, payload.scheduledTime, 'TAKEN', {
          scheduledDate: payload.scheduledDate || getLocalDateISO(),
        });
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'MEDIBRIDGE_ALARM_ACTION') {
        applySwAction(event.data);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onMessage);
    }

    // Also handle cold-open URL params created when a notification was clicked with no tab open
    if (!loading && reminders.length > 0 && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const alarmAction = params.get('alarmAction');
      const remId = Number(params.get('reminderId'));
      const schedTime = params.get('scheduledTime') || '';
      if (alarmAction && Number.isInteger(remId) && remId > 0 && schedTime) {
        applySwAction({
          action: alarmAction,
          reminderId: remId,
          scheduledDate: params.get('scheduledDate') || getLocalDateISO(),
          scheduledTime: schedTime,
          snoozeMinutes: Number(params.get('snoozeMinutes')) || activeSnoozeMinutes,
          triggerAt: Number(params.get('triggerAt')) || undefined,
        });
        params.delete('alarmAction');
        params.delete('reminderId');
        params.delete('scheduledDate');
        params.delete('scheduledTime');
        params.delete('snoozeMinutes');
        params.delete('triggerAt');
        const nextQs = params.toString();
        const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    }

    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onMessage);
      }
    };
  }, [loading, reminders.length, executeDoseAction, activeSnoozeMinutes]);

  const handleDoseAction = (
    reminder: Reminder,
    scheduledTime: string,
    status: 'TAKEN' | 'SKIPPED' | 'SNOOZED',
  ) => {
    if (status === 'TAKEN') {
      const alreadyLog = doseLogs.find(
        (l) =>
          l.reminderId === reminder.id &&
          l.scheduledDate === todayISO &&
          l.scheduledTime === scheduledTime,
      );
      if (alreadyLog?.status !== 'TAKEN') {
        const takenSlots = takenSlotsByReminder.get(reminder.id) ?? 0;
        const limitStatus = getDosageLimitStatus(takenSlots, reminder.doseCount, reminder.maxDailyDoses);
        if (limitStatus.limitUnits !== null && limitStatus.nextUnits > limitStatus.limitUnits) {
          setOverLimitConfirm({
            reminder,
            scheduledTime,
            nextUnits: limitStatus.nextUnits,
            maxUnits: limitStatus.limitUnits,
          });
          return;
        }
      }
    }
    void executeDoseAction(reminder, scheduledTime, status);
  };

  const handleAlarmMarkTaken = (alarm: ActiveAlarm) => {
    stopAlarmSound();
    setActiveAlarm(null);
    if (alarm.isTest || alarm.reminder.id === 0) {
      showToast('Test alarm confirmed.');
      return;
    }
    void executeDoseAction(alarm.reminder, alarm.scheduledTime, 'TAKEN');
  };

  const handleAlarmSnooze = (alarm: ActiveAlarm, minutes?: number) => {
    const mins = minutes ?? activeSnoozeMinutes;
    stopAlarmSound();
    setActiveAlarm(null);
    if (alarm.isTest || alarm.reminder.id === 0) {
      showToast(`Test alarm snoozed (${mins} min).`);
      return;
    }
    void executeDoseAction(alarm.reminder, alarm.scheduledTime, 'SNOOZED', {
      snoozeMinutes: mins,
      triggerAt: Date.now() + mins * 60 * 1000,
    });
  };

  const handleAlarmDismiss = (alarm: ActiveAlarm) => {
    stopAlarmSound();
    setActiveAlarm(null);
    if (alarm.isTest || alarm.reminder.id === 0) {
      showToast('Test alarm dismissed.');
      return;
    }
    void executeDoseAction(alarm.reminder, alarm.scheduledTime, 'SKIPPED');
  };

  const handleToggleAlarmMute = () => {
    const nextSound = !notifPrefs.soundEnabled;
    handleNotifPrefsChange({ ...notifPrefs, soundEnabled: nextSound });
    if (!nextSound) {
      stopAlarmSound();
    } else if (activeAlarm) {
      startAlarmSound(notifPrefs.tone);
    }
  };

  const handleRestock = async (reminder: Reminder, addUnits: number) => {
    try {
      const res = await apiFetch<{ reminder: Reminder }>(`/api/reminders/${reminder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ addStock: addUnits }),
      });
      setReminders((prev) => prev.map((r) => (r.id === res.reminder.id ? res.reminder : r)));
      showToast(`+${addUnits} ${reminder.medicineName}`);
      const remRefresh = await apiFetch<{ stockLogs: StockLog[] }>(`/api/reminders?date=${todayISO}`);
      setStockLogs(remRefresh.stockLogs);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Restock failed.');
    }
  };

  const handleThresholdUpdate = async (reminder: Reminder, threshold: number) => {
    try {
      const res = await apiFetch<{ reminder: Reminder }>(`/api/reminders/${reminder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ lowStockThreshold: threshold }),
      });
      setReminders((prev) => prev.map((r) => (r.id === res.reminder.id ? res.reminder : r)));
      showToast(`Alert threshold set to ${threshold}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update threshold.');
    }
  };

  const handleDeleteReminder = async (reminder: Reminder) => {
    try {
      await apiFetch(`/api/reminders/${reminder.id}`, { method: 'DELETE' });
      clearAlarmKeysForReminder(reminder.id);
      setReminders((prev) => prev.filter((r) => r.id !== reminder.id));
      setDoseLogs((prev) => prev.filter((l) => l.reminderId !== reminder.id));
      showToast(`Removed ${reminder.medicineName}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete reminder.');
    }
  };

  const openAddReminder = (draftName?: string) => {
    setEditReminder(null);
    setPrefillMedicine(null);
    setPrefillRxId(null);
    setDraftMedicineName(draftName ?? null);
    setAddReminderOpen(true);
  };

  const openEditReminder = (rem: Reminder) => {
    setPrefillMedicine(null);
    setPrefillRxId(null);
    setDraftMedicineName(null);
    setEditReminder(rem);
    setAddReminderOpen(true);
  };

  const handleQuickOrderPartnerLog = async (rem: Reminder, partnerName: string, url: string) => {
    const optionalRx = rem.isRxRequired
      ? findVerifiedPrescriptionFor({
          medicineId: rem.medicineId,
          name: rem.medicineName,
        })
      : undefined;
    try {
      await apiFetch('/api/order-logs', {
        method: 'POST',
        body: JSON.stringify({
          medicineId: rem.medicineId ?? null,
          medicineName: rem.medicineName,
          prescriptionId: optionalRx?.id ?? null,
          pharmacyPartner: partnerName,
          redirectUrl: url,
        }),
      });
      const ord = await apiFetch<{ logs: OrderRedirectLog[] }>('/api/order-logs');
      setOrderLogs(ord.logs);
    } catch {
      // Non-blocking order log
    }
  };

  const handleQuickSymptomSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSearchQuery(quickSymptomInput.trim());
    setRxFilter('all');
    setTab('search');
  };

  const rxMatchesTarget = (
    rx: Prescription,
    target: { medicineId: number | null; name: string },
  ): boolean => {
    if (rx.medicineId !== null && target.medicineId !== null) {
      return rx.medicineId === target.medicineId;
    }
    const snap = (rx.medicineNameSnapshot ?? '').trim().toLowerCase();
    const targetName = target.name.trim().toLowerCase();
    if (!snap || !targetName) return false;
    if (snap === targetName) return true;
    const snapCore = snap.split(/\s+/)[0] ?? '';
    const targetCore = targetName.split(/\s+/)[0] ?? '';
    return snapCore.length >= 4 && targetCore.length >= 4 && snapCore === targetCore;
  };

  // STRICT: only explicitly verified ('APPROVED') prescriptions unlock ordering & scheduling
  const findVerifiedPrescriptionFor = (target: {
    medicineId: number | null;
    name: string;
  }): Prescription | undefined => {
    return prescriptions.find((rx) => rx.status === 'APPROVED' && rxMatchesTarget(rx, target));
  };

  const findLatestPrescriptionFor = (target: {
    medicineId: number | null;
    name: string;
  }): Prescription | undefined => {
    return prescriptions.find((rx) => rxMatchesTarget(rx, target));
  };

  const handleVerifyExistingRx = async (rx: Prescription) => {
    setVerifyingRxId(rx.id);
    try {
      const res = await apiFetch<{ prescription: Prescription }>(`/api/prescriptions/${rx.id}/verify`, {
        method: 'POST',
      });
      setPrescriptions((prev) => prev.map((item) => (item.id === rx.id ? res.prescription : item)));
      if (res.prescription.status === 'APPROVED') {
        showToast(`Verified: ${res.prescription.medicineNameSnapshot || res.prescription.fileName}`);
      } else if (res.prescription.status === 'REJECTED') {
        showToast(res.prescription.issuedSummary || 'Prescription rejected — please upload a clearer copy.');
      } else {
        showToast(res.prescription.issuedSummary || 'Still pending verification.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to verify prescription right now.');
    } finally {
      setVerifyingRxId(null);
    }
  };

  const handleReminderOrderClick = (rem: Reminder) => {
    const optionalRx = rem.isRxRequired
      ? findVerifiedPrescriptionFor({
          medicineId: rem.medicineId,
          name: rem.medicineName,
        })
      : undefined;
    setOrderTarget({
      medicineId: rem.medicineId,
      medicineName: rem.medicineName,
      strength: rem.dosage,
      dosageForm: rem.dosageForm,
      imageUrl: rem.imageUrl,
      isRxRequired: Boolean(rem.isRxRequired),
      verifiedPrescriptionId: optionalRx?.id ?? null,
      verifiedPrescriptionName: optionalRx?.fileName ?? null,
    });
  };

  const handleMedicineOrderClick = (med: Medicine) => {
    const optionalRx = med.isRxRequired
      ? findVerifiedPrescriptionFor({ medicineId: med.id, name: med.name })
      : undefined;
    setOrderTarget({
      medicineId: med.id,
      medicineName: med.name,
      strength: med.strength,
      dosageForm: med.dosageForm,
      imageUrl: med.imageUrl,
      isRxRequired: Boolean(med.isRxRequired),
      verifiedPrescriptionId: optionalRx?.id ?? null,
      verifiedPrescriptionName: optionalRx?.fileName ?? null,
    });
  };

  const handleMedicineScheduleClick = (med: Medicine) => {
    const optionalRx = med.isRxRequired
      ? findVerifiedPrescriptionFor({ medicineId: med.id, name: med.name })
      : undefined;
    setEditReminder(null);
    setDraftMedicineName(null);
    setPrefillMedicine(med);
    setPrefillRxId(optionalRx?.id ?? null);
    setAddReminderOpen(true);
  };

  const handleRxVerified = (newRx: Prescription) => {
    setPrescriptions((prev) => [newRx, ...prev]);
    const currentGate = rxGate;
    setRxGate(null);
    if (!currentGate) return;

    if (newRx.status !== 'APPROVED') {
      if (newRx.status === 'PENDING') {
        showToast(
          `Uploaded for ${currentGate.medicine.name} — Pending Verification. Ordering stays locked until verified.`,
        );
      } else {
        showToast(
          newRx.issuedSummary ||
            `Prescription rejected for ${currentGate.medicine.name}. Please upload a valid, clear photo.`,
        );
      }
      setTab('prescriptions');
      return;
    }

    showToast(`Prescription verified for ${currentGate.medicine.name}.`);
    if (currentGate.intent === 'order') {
      setOrderTarget({
        medicineId: currentGate.medicine.id,
        medicineName: currentGate.medicine.name,
        strength: currentGate.medicine.strength,
        dosageForm: currentGate.medicine.dosageForm,
        imageUrl: currentGate.medicine.imageUrl,
        isRxRequired: true,
        verifiedPrescriptionId: newRx.id,
        verifiedPrescriptionName: newRx.fileName,
      });
    } else {
      setEditReminder(null);
      setDraftMedicineName(null);
      setPrefillMedicine(currentGate.medicine);
      setPrefillRxId(newRx.id);
      setAddReminderOpen(true);
    }
  };

  const renderExpiryBadge = (state: ExpiryState, daysDiff: number | null) => {
    if (state === 'EXPIRED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
          <CalendarX2 className="h-3 w-3 shrink-0" />
          <span>
            {t.expiredBadge}
            {daysDiff !== null ? ` · ${formatTemplate(t.expiredAgo, { days: Math.abs(daysDiff) })}` : ''}
          </span>
        </span>
      );
    }
    if (state === 'EXPIRING_SOON') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
          <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" />
          <span>
            {t.expiringSoonBadge}
            {daysDiff !== null ? ` · ${formatTemplate(t.expiresInDays, { days: daysDiff })}` : ''}
          </span>
        </span>
      );
    }
    if (state === 'VALID') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
          <ShieldCheck className="h-3 w-3 shrink-0" />
          <span>{t.validBadge}</span>
        </span>
      );
    }
    return null;
  };

  const renderExpiryFilterPills = () => (
    <div className="flex flex-wrap items-center gap-1.5">
      {([
        { id: 'ALL', label: t.expiryAll, count: reminders.length },
        { id: 'EXPIRED', label: t.expiryExpired, count: expiredReminders.length },
        { id: 'EXPIRING_SOON', label: t.expirySoon, count: expiringSoonReminders.length },
        {
          id: 'VALID',
          label: t.expiryValid,
          count: reminders.filter((r) => getExpiryStatus(r.expiryDate, todayISO).state === 'VALID').length,
        },
      ] as const).map((pill) => {
        const active = expiryFilter === pill.id;
        return (
          <button
            key={pill.id}
            type="button"
            onClick={() => setExpiryFilter(pill.id)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? pill.id === 'EXPIRED'
                  ? 'bg-red-600 text-white'
                  : pill.id === 'EXPIRING_SOON'
                    ? 'bg-amber-600 text-white'
                    : 'bg-teal-600 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <span>{pill.label}</span>
            <span className={`font-mono tabular-nums ${active ? 'text-white/85' : 'text-slate-400'}`}>
              {pill.count}
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderTimelineRows = (compactMode: boolean) => {
    if (loading) {
      return (
        <div className="divide-y divide-slate-100">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 px-6 py-4 animate-pulse bg-slate-50/40" />
          ))}
        </div>
      );
    }
    if (filteredTimelineSlots.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <CalendarClock className="h-9 w-9 text-slate-300" strokeWidth={1.5} />
          <h4 className="mt-3 text-sm font-semibold text-slate-900">{t.noRemindersTitle}</h4>
          <p className="mt-1 max-w-sm text-xs text-slate-500">{t.noRemindersDesc}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => openAddReminder()}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              {t.addFirstMedicine}
            </button>
            <button
              type="button"
              onClick={() => setTab('search')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t.browseCatalog}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="divide-y divide-slate-100">
        {filteredTimelineSlots.map(({ key, reminder, scheduledTime, log, expiry }) => {
          const isLow = reminder.currentStock <= reminder.lowStockThreshold;
          const slotMins = getMinutesFromMidnight(scheduledTime);
          const logStatus = log?.status;
          const takenSlots = takenSlotsByReminder.get(reminder.id) ?? 0;
          const limitInfo = getDosageLimitStatus(takenSlots, reminder.doseCount, reminder.maxDailyDoses);
          const displayState: 'TAKEN' | 'SNOOZED' | 'SKIPPED' | 'MISSED' | 'UPCOMING' =
            logStatus === 'TAKEN'
              ? 'TAKEN'
              : logStatus === 'SNOOZED'
                ? 'SNOOZED'
                : logStatus === 'SKIPPED'
                  ? 'SKIPPED'
                  : nowMinutes > slotMins + 15
                    ? 'MISSED'
                    : 'UPCOMING';

          return (
            <div
              key={key}
              className={`flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors hover:bg-slate-50/70 ${
                compactMode ? 'px-4 py-2.5' : 'px-5 sm:px-6 py-4'
              } ${expiry.state === 'EXPIRED' ? 'bg-red-50/35' : ''}`}
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-[72px] shrink-0">
                  <p className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {formatTime12h(scheduledTime)}
                  </p>
                  {!compactMode && (
                    <p className="text-[11px] text-slate-500">
                      {formatMealRelation(reminder.mealRelation)}
                    </p>
                  )}
                </div>

                <MedicineImage
                  src={reminder.imageUrl}
                  alt={reminder.medicineName}
                  dosageForm={reminder.dosageForm}
                  className={
                    compactMode
                      ? 'h-9 w-10 shrink-0 rounded-md border border-slate-200'
                      : 'h-12 w-14 shrink-0 rounded-lg border border-slate-200'
                  }
                />

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {reminder.medicineName}
                    </p>
                    {reminder.isRxRequired && (
                      <span className="text-[10px] font-bold text-red-700 bg-red-50 px-1.5 py-0.5 rounded">
                        Rx
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        displayState === 'TAKEN'
                          ? 'bg-emerald-50 text-emerald-700'
                          : displayState === 'SNOOZED'
                            ? 'bg-amber-50 text-amber-800'
                            : displayState === 'MISSED'
                              ? 'bg-red-50 text-red-700'
                              : displayState === 'SKIPPED'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-teal-50 text-teal-700'
                      }`}
                    >
                      {displayState === 'TAKEN' && <CheckCircle2 className="h-3 w-3" />}
                      {displayState === 'SNOOZED' && <Clock className="h-3 w-3" />}
                      {displayState === 'MISSED' && <AlertTriangle className="h-3 w-3" />}
                      {displayState === 'SKIPPED' && <SkipForward className="h-3 w-3" />}
                      {displayState === 'UPCOMING' && <Hourglass className="h-3 w-3" />}
                      <span>
                        {displayState === 'TAKEN'
                          ? t.taken
                          : displayState === 'SNOOZED'
                            ? `${t.snoozed}${log?.snoozedUntil ? ` · ${log.snoozedUntil}` : ''}`
                            : displayState === 'MISSED'
                              ? t.missed
                              : displayState === 'SKIPPED'
                                ? t.skipped
                                : t.upcoming}
                      </span>
                    </span>
                    {renderExpiryBadge(expiry.state, expiry.daysDiff)}
                  </div>

                  <p className="text-xs text-slate-600 tabular-nums">
                    {reminder.dosage} · {reminder.dosageForm} · {reminder.doseCount}{' '}
                    {reminder.doseCount === 1 ? 'unit' : 'units'} ·{' '}
                    <span className={isLow ? 'font-semibold text-amber-700' : 'text-slate-600'}>
                      {reminder.currentStock} left
                    </span>
                  </p>

                  {(reminder.maxDailyDosage || limitInfo.limitUnits) && (
                    <p className="text-[11px] font-bold text-red-600 flex flex-wrap items-center gap-1.5">
                      <ShieldAlert className="h-3 w-3 shrink-0" />
                      <span>
                        {t.dailyLimitLabel}:{' '}
                        {reminder.maxDailyDosage || `${limitInfo.limitUnits} units/day`}
                      </span>
                      {limitInfo.level === 'EXCEEDED' && (
                        <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] text-white">
                          {formatTemplate(t.exceededLimitWarning, {
                            used: limitInfo.consumedUnits,
                            max: limitInfo.limitUnits ?? 0,
                          })}
                        </span>
                      )}
                      {limitInfo.level === 'APPROACHING' && (
                        <span className="underline">
                          {formatTemplate(t.approachingLimitWarning, {
                            used: limitInfo.consumedUnits,
                            max: limitInfo.limitUnits ?? 0,
                          })}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDoseAction(reminder, scheduledTime, 'TAKEN')}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    logStatus === 'TAKEN'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-teal-600 text-white hover:bg-teal-700'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{logStatus === 'TAKEN' ? t.taken : t.take}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDoseAction(reminder, scheduledTime, 'SNOOZED')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>{t.snooze10m}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDoseAction(reminder, scheduledTime, 'SKIPPED')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  <span>{t.skip}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditReminder(reminder)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-teal-400 hover:text-teal-700 hover:bg-teal-50/60 transition-colors cursor-pointer"
                  title={`${t.edit} ${reminder.medicineName}`}
                  aria-label={`${t.edit} ${reminder.medicineName}`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderRefillWidget = () => (
    <section className="rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <h3 className="text-sm font-semibold text-slate-900">{t.lowStockWidgetTitle}</h3>
        <button
          type="button"
          onClick={() => setTab('stock')}
          className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
        >
          {t.navStock}
        </button>
      </div>
      {lowStockReminders.length === 0 ? (
        <div className="px-5 py-7 text-center">
          <CheckCircle2 className="h-7 w-7 mx-auto text-emerald-500" strokeWidth={1.6} />
          <p className="mt-2 text-xs font-semibold text-slate-900">{t.stockHealthy}</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {lowStockReminders.map((rem) => {
            const apollo = PHARMACY_PARTNERS[0];
            const onemg = PHARMACY_PARTNERS[1];
            const exp = getExpiryStatus(rem.expiryDate, todayISO);
            return (
              <div key={rem.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MedicineImage
                      src={rem.imageUrl}
                      alt={rem.medicineName}
                      dosageForm={rem.dosageForm}
                      className="h-10 w-11 shrink-0 rounded-md border border-slate-200"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-slate-900 truncate">{rem.medicineName}</p>
                      <p className="text-[11px] font-medium text-amber-700 tabular-nums">
                        {rem.currentStock} left · alert ≤ {rem.lowStockThreshold}
                      </p>
                      {renderExpiryBadge(exp.state, exp.daysDiff)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditReminder(rem)}
                    className="p-1.5 text-slate-400 hover:text-teal-700 cursor-pointer"
                    aria-label={`${t.edit} ${rem.medicineName}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {rem.isRxRequired &&
                  !findVerifiedPrescriptionFor({
                    medicineId: rem.medicineId,
                    name: rem.medicineName,
                  }) ? (
                    <button
                      type="button"
                      onClick={() => handleReminderOrderClick(rem)}
                      className="col-span-3 inline-flex items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                    >
                      <Lock className="h-3 w-3 shrink-0" />
                      <span>Verify Rx to Order Refill</span>
                    </button>
                  ) : (
                    <>
                      <a
                        href={apollo.buildUrl(rem.medicineName)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          void handleQuickOrderPartnerLog(rem, apollo.name, apollo.buildUrl(rem.medicineName))
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 transition-colors"
                      >
                        <span>Apollo</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0" />
                      </a>
                      <a
                        href={onemg.buildUrl(rem.medicineName)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          void handleQuickOrderPartnerLog(rem, onemg.name, onemg.buildUrl(rem.medicineName))
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 transition-colors"
                      >
                        <span>1mg</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleReminderOrderClick(rem)}
                        className="rounded-md bg-amber-700 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800 transition-colors cursor-pointer"
                      >
                        {t.refill}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderQuickSearchWidget = () => (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm space-y-3.5">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{t.quickSymptomSearch}</h3>
      </div>
      <form onSubmit={handleQuickSymptomSubmit} className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            value={quickSymptomInput}
            onChange={(e) => setQuickSymptomInput(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 transition-colors cursor-pointer shrink-0"
        >
          Go
        </button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_SYMPTOMS.map((sym) => (
          <button
            key={sym}
            type="button"
            onClick={() => {
              setSearchQuery(sym);
              setRxFilter('all');
              setTab('search');
            }}
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium capitalize text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 transition-colors cursor-pointer"
          >
            {sym}
          </button>
        ))}
      </div>
    </section>
  );

  const navItems: Array<{
    id: PatientTab;
    label: string;
    shortLabel: string;
    icon: typeof CalendarClock;
    count?: number;
  }> = [
    { id: 'schedule', label: 'Dashboard', shortLabel: 'Home', icon: CalendarClock, count: timelineSlots.length || undefined },
    { id: 'search', label: t.navSearch, shortLabel: 'Search', icon: Search },
    { id: 'stock', label: t.navStock, shortLabel: 'Stock', icon: Package, count: lowStockReminders.length + totalExpiryAlerts || undefined },
    { id: 'adherence', label: 'Adherence Log', shortLabel: 'History', icon: Activity },
    { id: 'prescriptions', label: t.navPrescriptions, shortLabel: 'Rx', icon: FileText, count: activeRxCount || undefined },
    { id: 'records', label: 'Health Records', shortLabel: 'Records', icon: FolderHeart },
    { id: 'orders', label: t.navOrders, shortLabel: 'Orders', icon: History },
    { id: 'settings', label: t.settings, shortLabel: 'Settings', icon: Settings },
  ];

  const pageTitles: Record<PatientTab, string> = {
    schedule: 'Dashboard',
    search: t.navSearch,
    stock: t.navStock,
    adherence: 'Adherence Tracking & History',
    prescriptions: t.navPrescriptions,
    records: 'Health Records',
    orders: t.navOrders,
    settings: t.settings,
  };

  const slotBreakdown = timelineSlots.reduce(
    (acc, slot) => {
      const slotMins = getMinutesFromMidnight(slot.scheduledTime);
      if (slot.log?.status === 'TAKEN') acc.taken += 1;
      else if (slot.log?.status === 'SNOOZED') acc.snoozed += 1;
      else if (slot.log?.status === 'SKIPPED') acc.skipped += 1;
      else if (nowMinutes > slotMins + 15) acc.missed += 1;
      else acc.upcoming += 1;
      return acc;
    },
    { taken: 0, upcoming: 0, snoozed: 0, missed: 0, skipped: 0 },
  );

  // Live 10-day bar chart data & category donut breakdown (MediStock style)
  const dailyActivityPoints = useMemo(() => {
    const out: Array<{ label: string; taken: number; scheduled: number }> = [];
    const totalSchedPerDay = timelineSlots.length;
    for (let i = 9; i >= 0; i--) {
      const d = new Date(nowDate);
      d.setDate(d.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      if (i === 0) {
        out.push({ label, taken: takenCount, scheduled: totalSchedPerDay });
      } else {
        const logsForDay = doseLogs.filter((l) => l.scheduledDate === iso);
        const takenForDay = logsForDay.filter((l) => l.status === 'TAKEN').length;
        out.push({
          label,
          taken: takenForDay,
          scheduled: Math.max(logsForDay.length, totalSchedPerDay > 0 ? Math.min(totalSchedPerDay, takenForDay + (i % 2)) : 0),
        });
      }
    }
    return out;
  }, [nowDate, timelineSlots.length, takenCount, doseLogs]);

  const categoryDonutData = useMemo((): { slices: CategorySlice[]; total: number; sublabel: string } => {
    const palette = ['#199F60', '#0F4F3C', '#E59A24', '#2563EB', '#64748B'];
    const map = new Map<string, number>();

    const useReminders = reminders.length > 0;
    if (useReminders) {
      for (const rem of reminders) {
        const matched = allMedicines.find((m) => m.id === rem.medicineId);
        const rawCat = matched?.category || rem.dosageForm || 'Other';
        const shortCat = rawCat.split('&')[0].trim();
        map.set(shortCat, (map.get(shortCat) ?? 0) + 1);
      }
    } else {
      for (const med of allMedicines) {
        const shortCat = (med.category || 'Other').split('&')[0].trim();
        map.set(shortCat, (map.get(shortCat) ?? 0) + 1);
      }
    }

    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    const top4 = sorted.slice(0, 4);
    const othersCount = sorted.slice(4).reduce((s, [, c]) => s + c, 0);
    const finalEntries = othersCount > 0 ? [...top4, ['Others', othersCount] as [string, number]] : top4;
    const total = finalEntries.reduce((s, [, c]) => s + c, 0) || 0;

    if (total === 0) {
      return { slices: [], total: 0, sublabel: 'items' };
    }

    const slices: CategorySlice[] = finalEntries.map(([label, count], idx) => ({
      label,
      count,
      percent: Math.max(1, Math.round((count / total) * 100)),
      color: palette[idx % palette.length],
    }));

    return { slices, total, sublabel: useReminders ? 'scheduled' : 'catalogue' };
  }, [reminders, allMedicines]);

  // Combined low stock & expiring soon table rows matching MediStock reference
  const tableRows = useMemo(() => {
    return [...reminders]
      .map((r) => {
        const exp = getExpiryStatus(r.expiryDate, todayISO);
        const isCritical = r.currentStock <= Math.max(2, Math.floor(r.lowStockThreshold / 2));
        const isLow = r.currentStock <= r.lowStockThreshold;
        const matched = allMedicines.find((m) => m.id === r.medicineId);
        const category = matched?.category.split('&')[0].trim() || r.dosageForm;
        let status: 'Critical' | 'Expired' | 'Low stock' | 'Expiring' | 'In stock' = 'In stock';
        let dotColor = '#199F60';
        let badgeCls = 'bg-emerald-50 text-emerald-700';
        let priority = 5;

        if (exp.state === 'EXPIRED') {
          status = 'Expired';
          dotColor = '#DC2626';
          badgeCls = 'bg-red-50 text-red-700';
          priority = 0;
        } else if (isCritical) {
          status = 'Critical';
          dotColor = '#DC2626';
          badgeCls = 'bg-red-50 text-red-700';
          priority = 1;
        } else if (isLow) {
          status = 'Low stock';
          dotColor = '#D97706';
          badgeCls = 'bg-amber-50 text-amber-700';
          priority = 2;
        } else if (exp.state === 'EXPIRING_SOON') {
          status = 'Expiring';
          dotColor = '#D97706';
          badgeCls = 'bg-amber-50 text-amber-700';
          priority = 3;
        }
        return { reminder: r, exp, category, status, dotColor, badgeCls, priority };
      })
      .sort((a, b) => a.priority - b.priority || a.reminder.currentStock - b.reminder.currentStock);
  }, [reminders, allMedicines, todayISO]);

  const urgentReorder = useMemo(() => {
    return tableRows.find((row) => row.status === 'Critical' || row.status === 'Low stock' || row.status === 'Expired') ?? null;
  }, [tableRows]);

  const userInitials = (user.name || 'P')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen flex overflow-x-hidden bg-[#ECF2F1] text-[#0F2F2A]">
      {/* Deep Forest-Emerald Desktop Sidebar (MediStock aesthetic) */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#0D2F29] text-white">
        {/* Top Sidebar Header: Brand Logo + User Profile Summary */}
        <div className="border-b border-white/10 px-5 pt-5 pb-4 space-y-3.5">
          <BrandLogo sizeClass="h-9 w-9" showWordmark onDark wordmarkClassName="text-base" />
          <div className="rounded-xl bg-[#143B34] border border-white/10 p-2.5 space-y-2">
            <button
              type="button"
              onClick={() => setTab('settings')}
              className="w-full flex items-center gap-2.5 text-left cursor-pointer"
            >
              <div className="h-9 w-9 shrink-0 rounded-full overflow-hidden bg-[#1D4B43] border border-emerald-400/30 flex items-center justify-center text-emerald-100 text-xs font-bold">
                {user.avatarUrl && !sidebarAvatarError ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name}
                    onError={() => setSidebarAvatarError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{userInitials}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-white">{user.name}</p>
                <p className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300">
                  <span>Patient</span>
                  {user.patientProfile?.bloodGroup && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{user.patientProfile.bloodGroup}</span>
                    </>
                  )}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-[11px] font-medium text-[#D5E7E2] transition-colors cursor-pointer"
            >
              <LogOut className="h-3 w-3" />
              <span>{t.signOut}</span>
            </button>
          </div>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#1D4B43] text-white shadow-sm'
                    : 'text-[#9AB5AE] hover:bg-[#153D36] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${active ? 'text-[#39D089]' : ''}`}
                    strokeWidth={active ? 2.2 : 1.8}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`font-mono text-[11px] tabular-nums rounded-full px-2 py-0.5 ${
                      item.id === 'stock' && (lowStockReminders.length > 0 || totalExpiryAlerts > 0)
                        ? 'bg-red-500/20 text-red-200 font-bold'
                        : active
                          ? 'bg-[#28A46B]/30 text-emerald-100 font-bold'
                          : 'text-[#7FA098]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Language selector */}
        <div className="mx-3 mb-4 rounded-xl bg-[#143B34] border border-white/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#A9C4BD]">{t.language}</span>
            <LanguageSwitcher value={language} onChange={setLanguage} compact />
          </div>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-slate-900/40 backdrop-blur-[1px]"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="flex h-full w-72 max-w-[82vw] flex-col bg-white border-r border-slate-200 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Mobile Drawer Header: Logo + Profile Summary */}
            <div className="px-4 pt-4 pb-3 border-b border-slate-200 space-y-3 bg-[#F8FAFC]">
              <div className="flex items-center justify-between">
                <BrandLogo sizeClass="h-8 w-8" showWordmark wordmarkClassName="text-base" />
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                  aria-label="Close navigation"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setTab('settings');
                    setMobileNavOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <div className="h-9 w-9 shrink-0 rounded-full overflow-hidden bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-800 text-xs font-bold">
                    {user.avatarUrl && !sidebarAvatarError ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.name}
                        onError={() => setSidebarAvatarError(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span>{userInitials}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-900">{user.name}</p>
                    <p className="truncate text-[10px] font-medium text-[#0D9488]">
                      Patient · {user.email}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <LogOut className="h-3 w-3" />
                  <span>{t.signOut}</span>
                </button>
              </div>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium cursor-pointer ${
                      tab === item.id ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs text-slate-600">{t.language}</span>
                <LanguageSwitcher value={language} onChange={setLanguage} compact />
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 sm:gap-3 border-b border-[#E2EAE8] bg-white/95 backdrop-blur-sm px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-base sm:text-lg font-bold text-[#0F2F2A]">
                {tab === 'schedule' ? 'Health & Inventory Overview' : pageTitles[tab]}
              </h1>
              <p className="text-[11px] font-medium text-slate-500 hidden sm:block">
                {getGreeting(nowDate.getHours())}, {firstName} · {todayLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center relative">
              <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={quickSymptomInput}
                onChange={(e) => setQuickSymptomInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickSymptomInput.trim()) {
                    setSearchQuery(quickSymptomInput.trim());
                    setRxFilter('all');
                    setTab('search');
                  }
                }}
                placeholder="Search medicine…"
                className="w-48 xl:w-56 rounded-full border border-[#DCE5E3] bg-[#F4F8F7] pl-8 pr-3 py-1.5 text-xs text-[#0F2F2A] placeholder:text-slate-400 focus:border-[#28A46B] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="lg:hidden">
              <LanguageSwitcher value={language} onChange={setLanguage} compact />
            </div>
            <button
              type="button"
              onClick={() => openAddReminder()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#28A46B] px-3.5 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F8B59] transition-colors shadow-sm whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.addMedicine}</span>
              <span className="sm:hidden">Add</span>
            </button>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-5 sm:py-6 pb-24 lg:pb-8 space-y-5">
          {errorBanner && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {errorBanner}
            </div>
          )}

          {/* Persistent Expiry Safety Alert Banner */}
          {totalExpiryAlerts > 0 && (
            <div
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border px-5 py-3.5 shadow-sm ${
                expiredReminders.length > 0
                  ? 'border-red-300 bg-red-50 text-red-900'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-3">
                <CalendarX2
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    expiredReminders.length > 0 ? 'text-red-600' : 'text-amber-600'
                  }`}
                />
                <div className="text-xs">
                  <p className="text-sm font-bold">
                    {t.expiryAlertBannerTitle} — {expiredReminders.length} {t.expiryExpired},{' '}
                    {expiringSoonReminders.length} {t.expirySoon}
                  </p>
                  <p className="mt-0.5">
                    {[...expiredReminders, ...expiringSoonReminders]
                      .slice(0, 4)
                      .map((r) => `${r.medicineName} (${r.expiryDate})`)
                      .join(' · ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExpiryFilter(expiredReminders.length > 0 ? 'EXPIRED' : 'EXPIRING_SOON');
                  setTab('schedule');
                }}
                className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap ${
                  expiredReminders.length > 0
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                Review
              </button>
            </div>
          )}

          {/* Persistent Amber Low-Stock Refill Alert */}
          {lowStockReminders.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-amber-300/90 bg-amber-50 px-5 py-3.5 shadow-sm">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-950">
                    {t.lowStockAlertTitle} — {lowStockReminders.length}
                  </p>
                  <p className="mt-0.5 text-xs text-amber-900">
                    {lowStockReminders.map((r) => `${r.medicineName} (${r.currentStock} left)`).join(' · ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const first = lowStockReminders[0];
                  if (!first) return;
                  handleReminderOrderClick(first);
                }}
                className="shrink-0 rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 transition-colors whitespace-nowrap cursor-pointer shadow-sm"
              >
                {t.orderRefillNow}
              </button>
            </div>
          )}

          {/* ==================== DASHBOARD (MEDISTOCK DESIGN + 3 LAYOUT TEMPLATES) ==================== */}
          {tab === 'schedule' && (
            <div className="space-y-5">
              {/* Row 1: 4 Crisp White MediStock KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setExpiryFilter('ALL');
                    setTab('stock');
                  }}
                  className="text-left group rounded-2xl border border-[#E2EAE8] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] hover:border-[#28A46B]/50 hover:-translate-y-0.5 transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Total Medicines
                    </p>
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E6F5EE] text-[#199F60] shrink-0">
                      <Pill className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#0F2F2A] tabular-nums">
                    {reminders.length}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-[#199F60]">
                    View scheduled list →
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setExpiryFilter('ALL');
                    setTab('stock');
                  }}
                  className="text-left group rounded-2xl border border-[#E2EAE8] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] hover:border-amber-300 hover:-translate-y-0.5 transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Low Stock
                    </p>
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 shrink-0">
                      <AlertTriangle className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#0F2F2A] tabular-nums">
                    {lowStockReminders.length}
                  </p>
                  <p className={`mt-1 text-[11px] font-medium ${lowStockReminders.length > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                    {lowStockReminders.length > 0 ? `${lowStockReminders.length} need refill →` : 'Inventory stocked'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setExpiryFilter(expiredReminders.length > 0 ? 'EXPIRED' : 'EXPIRING_SOON');
                    setTab('stock');
                  }}
                  className="text-left group rounded-2xl border border-[#E2EAE8] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] hover:border-red-300 hover:-translate-y-0.5 transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Expiring ≤ 30 Days
                    </p>
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500 shrink-0">
                      <CalendarX2 className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#0F2F2A] tabular-nums">
                    {totalExpiryAlerts}
                  </p>
                  <p className={`mt-1 text-[11px] font-medium ${expiredReminders.length > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                    {expiredReminders.length} expired · {expiringSoonReminders.length} soon →
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setTab('adherence')}
                  className="text-left group rounded-2xl border border-[#E2EAE8] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(15,47,42,0.04)] hover:border-teal-300 hover:-translate-y-0.5 transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Doses Today
                    </p>
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E6F5EE] text-[#199F60] shrink-0">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#0F2F2A] tabular-nums">
                    {takenCount}
                    <span className="text-base font-medium text-slate-400">/{timelineSlots.length}</span>
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-[#199F60]">
                    ▲ {timelineSlots.length > 0 ? Math.round((takenCount / timelineSlots.length) * 100) : 0}% · view dose log →
                  </p>
                </button>
              </div>

              {/* Compact Quick Actions + Next Dose Countdown + Template Picker Bar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-2xl border border-[#E2EAE8] bg-white px-4 py-3 shadow-[0_2px_10px_rgba(15,47,42,0.03)]">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 min-w-0">
                  {nextDose ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F5EE] px-3 py-1 text-[#0F4F3C] font-semibold">
                      <Clock className="h-3.5 w-3.5 text-[#199F60]" />
                      <span>
                        {t.nextDose}: {nextDose.reminder.medicineName} ({nextDose.countdown})
                      </span>
                    </span>
                  ) : (
                    <span className="font-medium text-slate-500">{t.noDosesScheduledYet}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab('search')}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E3] bg-[#F6F9F8] px-3 py-1 font-semibold text-[#0F2F2A] hover:bg-[#E6F5EE] cursor-pointer"
                  >
                    <Search className="h-3 w-3 text-[#199F60]" />
                    <span>Search</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('search');
                      setTimeout(() => rxInputTriggerRef.current?.click(), 180);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E3] bg-[#F6F9F8] px-3 py-1 font-semibold text-[#0F2F2A] hover:bg-[#E6F5EE] cursor-pointer"
                  >
                    <FileScan className="h-3 w-3 text-[#199F60]" />
                    <span>Upload Rx</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  {DASHBOARD_TEMPLATES.map((tpl) => {
                    const active = template === tpl.id;
                    const Icon = tpl.id === 'compact' ? List : tpl.id === 'focus' ? ShieldCheck : LayoutGrid;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleTemplateChange(tpl.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#0D2F29] text-white'
                            : 'bg-[#F0F5F4] text-slate-600 hover:bg-[#E2ECE9]'
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        <span>{t[tpl.labelKey]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Undecided notification banner */}
              {notifPermission === 'default' && !notifDismissed && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#DCE5E3] bg-white px-5 py-3 shadow-sm">
                  <div className="flex items-start gap-2.5">
                    <Bell className="h-4 w-4 shrink-0 text-[#199F60] mt-0.5" />
                    <p className="text-xs font-medium text-[#0F2F2A]">{t.enableAlerts}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setNotifDismissed(true)}
                      className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 cursor-pointer"
                    >
                      {t.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={enableNotifications}
                      className="rounded-full bg-[#28A46B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1F8B59] cursor-pointer"
                    >
                      {t.enableAlerts}
                    </button>
                  </div>
                </div>
              )}

              {/* TEMPLATE: CLINICAL (EXACT MEDISTOCK LAYOUT) */}
              {template === 'clinical' && (
                <div className="space-y-5">
                  {/* Row 2: Dual-Series Bar Chart + Category Donut Chart */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                    <div className="xl:col-span-7">
                      <DoseActivityBarChart
                        points={dailyActivityPoints}
                        title="Doses & Adherence"
                        subtitle="Taken vs scheduled · Last 10 days"
                      />
                    </div>
                    <div className="xl:col-span-5">
                      <CategoryDonutChart
                        slices={categoryDonutData.slices}
                        total={categoryDonutData.total}
                        centerSublabel={categoryDonutData.sublabel}
                        title="Stock by Category"
                      />
                    </div>
                  </div>

                  {/* Row 3: Low stock & expiring soon TABLE + Reorder Alert Spotlight Card */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    <section
                      className={`${urgentReorder ? 'xl:col-span-8' : 'xl:col-span-12'} rounded-2xl border border-[#E2EAE8] bg-white shadow-[0_2px_10px_rgba(15,47,42,0.04)] overflow-hidden`}
                    >
                      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
                        <h3 className="font-display text-sm font-bold text-[#0F2F2A]">
                          Low stock &amp; expiring soon
                        </h3>
                        <button
                          type="button"
                          onClick={() => setTab('stock')}
                          className="text-xs font-semibold text-[#199F60] hover:underline cursor-pointer"
                        >
                          View all {reminders.length}
                        </button>
                      </div>

                      {tableRows.length === 0 ? (
                        <div className="px-6 py-10 text-center text-xs text-slate-500">
                          {t.noStockTitle}{' '}
                          <button
                            type="button"
                            onClick={() => openAddReminder()}
                            className="font-semibold text-[#199F60] hover:underline cursor-pointer"
                          >
                            + {t.addMedicine}
                          </button>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                <th className="py-2.5 pl-5 pr-3">Medicine</th>
                                <th className="py-2.5 px-3 hidden sm:table-cell">Category</th>
                                <th className="py-2.5 px-3 hidden md:table-cell">Dosage</th>
                                <th className="py-2.5 px-3">Expiry</th>
                                <th className="py-2.5 px-3 text-right">In Stock</th>
                                <th className="py-2.5 pl-3 pr-5 text-right">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50 text-xs">
                              {tableRows.slice(0, 6).map((row) => (
                                <tr
                                  key={row.reminder.id}
                                  className="hover:bg-[#F7FAF9] transition-colors cursor-pointer"
                                  onClick={() => openEditReminder(row.reminder)}
                                >
                                  <td className="py-2.5 pl-5 pr-3 font-semibold text-[#0F2F2A] whitespace-nowrap">
                                    <span className="inline-flex items-center gap-2.5">
                                      <MedicineImage
                                        src={row.reminder.imageUrl}
                                        alt={row.reminder.medicineName}
                                        dosageForm={row.reminder.dosageForm}
                                        className="h-8 w-9 rounded-md border border-slate-200 shrink-0"
                                      />
                                      <span className="truncate max-w-[155px]">{row.reminder.medicineName}</span>
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 text-slate-500 hidden sm:table-cell whitespace-nowrap">
                                    {row.category}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-[11px] text-slate-500 hidden md:table-cell whitespace-nowrap">
                                    {row.reminder.dosage}
                                  </td>
                                  <td
                                    className={`py-3 px-3 whitespace-nowrap font-medium ${
                                      row.exp.state === 'EXPIRED'
                                        ? 'text-red-600'
                                        : row.exp.state === 'EXPIRING_SOON'
                                          ? 'text-amber-600'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {row.reminder.expiryDate || '—'}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono font-bold text-[#0F2F2A] tabular-nums">
                                    {row.reminder.currentStock}
                                  </td>
                                  <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                                    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${row.badgeCls}`}>
                                      {row.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>

                    {/* Floating-Style Reorder Alert Card matching MediStock reference */}
                    {urgentReorder && (
                      <aside className="xl:col-span-4 rounded-2xl border border-[#E2EAE8] bg-white p-4 shadow-[0_8px_28px_rgba(15,47,42,0.08)] flex items-center gap-4">
                        <MedicineImage
                          src={urgentReorder.reminder.imageUrl}
                          alt={urgentReorder.reminder.medicineName}
                          dosageForm={urgentReorder.reminder.dosageForm}
                          className="h-24 w-20 rounded-xl border border-slate-100 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-2">
                          <div>
                            <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-red-600">
                              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                              <span>{urgentReorder.status === 'Expired' ? 'Expiry Alert' : 'Reorder Alert'}</span>
                            </p>
                            <h4 className="font-display text-sm font-bold text-[#0F2F2A] truncate mt-0.5">
                              {urgentReorder.reminder.medicineName}
                            </h4>
                            <p className="text-[11px] text-slate-500 truncate">
                              Only {urgentReorder.reminder.currentStock} left · {urgentReorder.category}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleReminderOrderClick(urgentReorder.reminder)}
                            className="w-full rounded-full bg-[#28A46B] hover:bg-[#1F8B59] px-4 py-2 text-xs font-semibold text-white transition-colors shadow-sm cursor-pointer"
                          >
                            Reorder {urgentReorder.reminder.totalQuantity || 30} units
                          </button>
                        </div>
                      </aside>
                    )}
                  </div>

                  {/* Row 4: Interactive Today's Medication Schedule + Quick Adherence Ring */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    <section className="xl:col-span-8 rounded-2xl border border-[#E2EAE8] bg-white shadow-[0_2px_10px_rgba(15,47,42,0.04)] overflow-hidden">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                        <h3 className="font-display text-sm font-bold text-[#0F2F2A]">{t.todayTimeline}</h3>
                        {renderExpiryFilterPills()}
                      </div>
                      {renderTimelineRows(false)}
                    </section>
                    <div className="xl:col-span-4 space-y-5">
                      <AdherenceChart
                        total={timelineSlots.length}
                        taken={slotBreakdown.taken}
                        upcoming={slotBreakdown.upcoming}
                        snoozed={slotBreakdown.snoozed}
                        missed={slotBreakdown.missed}
                        skipped={slotBreakdown.skipped}
                      />
                      {renderQuickSearchWidget()}
                    </div>
                  </div>
                </div>
              )}

              {/* TEMPLATE: COMPACT TIMELINE */}
              {template === 'compact' && (
                <section className="rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{t.todayTimeline}</h3>
                      {nextDose && (
                        <span className="text-xs font-mono font-semibold text-[#0D9488] tabular-nums">
                          ({nextDose.reminder.medicineName} {nextDose.countdown})
                        </span>
                      )}
                    </div>
                    {renderExpiryFilterPills()}
                  </div>
                  {renderTimelineRows(true)}
                </section>
              )}

              {/* TEMPLATE: FOCUS & REFILL */}
              {template === 'focus' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                    {renderRefillWidget()}
                    <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm space-y-4">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">{t.expiryAlertBannerTitle}</h3>
                        {renderExpiryFilterPills()}
                      </div>
                      {expiredReminders.length === 0 && expiringSoonReminders.length === 0 ? (
                        <div className="py-6 text-center">
                          <ShieldCheck className="h-7 w-7 mx-auto text-emerald-500" />
                          <p className="mt-2 text-xs font-semibold text-slate-800">{t.validBadge}</p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {[...expiredReminders, ...expiringSoonReminders].map((r) => {
                            const exp = getExpiryStatus(r.expiryDate, todayISO);
                            return (
                              <div
                                key={r.id}
                                className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                                  exp.state === 'EXPIRED'
                                    ? 'border-red-200 bg-red-50/70'
                                    : 'border-amber-200 bg-amber-50/70'
                                }`}
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-slate-900 truncate">{r.medicineName}</p>
                                  <p className="mt-0.5 text-[11px] font-mono text-slate-600">{r.expiryDate}</p>
                                  <div className="mt-1">{renderExpiryBadge(exp.state, exp.daysDiff)}</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openEditReminder(r)}
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  {t.edit}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>

                  <section className="rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
                      <h3 className="text-base font-semibold text-slate-900">{t.todayTimeline}</h3>
                      {renderExpiryFilterPills()}
                    </div>
                    {renderTimelineRows(false)}
                  </section>
                </div>
              )}
            </div>
          )}

          {/* ==================== SYMPTOM & MEDICINE SEARCH ==================== */}
          {tab === 'search' && (
            <div className="space-y-5">
              {/* Photo Scan Bar (Upload Tablet Photo + Upload Prescription Photo) & Recent Searches */}
              <SearchScanPanel
                scanningTablet={scanningTablet}
                scanningRx={scanningRx}
                rxScanResult={rxScanResult}
                tabletScanResult={tabletScanResult}
                scanError={scanError}
                recentSearches={recentSearches}
                onUploadTabletPhoto={(file) => void handleScanTabletPhoto(file)}
                onUploadRxPhoto={(file) => void handleScanPrescriptionPhoto(file)}
                onClearRxScan={() => setRxScanResult(null)}
                onClearTabletScan={() => setTabletScanResult(null)}
                onSelectRecentSearch={(q) => {
                  setSearchQuery(q);
                  setRxFilter('all');
                }}
                onClearRecentSearches={() => {
                  clearRecentSearches();
                  setRecentSearches([]);
                  showToast('Recent searches cleared.');
                }}
                rxInputTriggerRef={rxInputTriggerRef}
              />

              <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 shadow-sm"
                  />
                </div>
                <div className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-1 shrink-0">
                  {([
                    { id: 'all', label: t.allFilter },
                    { id: 'otc', label: t.otcOnly },
                    { id: 'rx', label: t.rxRequired },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRxFilter(opt.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        rxFilter === opt.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {SYMPTOM_CHIPS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => setSearchQuery(searchQuery === sym ? '' : sym)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer ${
                      searchQuery === sym
                        ? 'border-[#0D9488] bg-teal-50 text-[#0D9488]'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>

              {/* Saved Medicine Searches Watchlist */}
              {savedSearches.length > 0 && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-teal-900">{t.savedSearchesTitle}</p>
                  <div className="flex flex-wrap gap-2">
                    {savedSearches.map((saved) => (
                      <div
                        key={saved.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setSearchQuery(saved.query)}
                          className="font-medium text-slate-800 hover:text-[#0D9488] cursor-pointer"
                        >
                          {saved.query}
                        </button>
                        <button
                          type="button"
                          onClick={() => openAddReminder(saved.query)}
                          className="text-[11px] font-semibold text-[#0D9488] hover:underline cursor-pointer pl-1 border-l border-slate-200"
                        >
                          + {t.addMedicine}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSavedSearch(saved.id)}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Remove ${saved.query}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Medicine Cards Grid (Clean — NO per-card upload buttons!) */}
              {searchLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div key={i} className="h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
                  ))}
                </div>
              ) : medicines.length === 0 ? (
                <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/50 py-12 px-6 text-center shadow-sm space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                    <AlertTriangle className="h-6 w-6" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h3 className="text-base font-bold text-slate-900">{t.medicineNotFoundTitle}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {formatTemplate(t.medicineNotFoundDesc, { query: searchQuery.trim() || 'your query' })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    {searchQuery.trim() && (
                      <button
                        type="button"
                        disabled={savingSearch}
                        onClick={handleSaveCurrentSearch}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer shadow-sm"
                      >
                        {savedSearches.some(
                          (s) => s.query.toLowerCase() === searchQuery.trim().toLowerCase(),
                        ) ? (
                          <BookmarkCheck className="h-4 w-4" />
                        ) : (
                          <BookmarkPlus className="h-4 w-4" />
                        )}
                        <span>
                          {savedSearches.some(
                            (s) => s.query.toLowerCase() === searchQuery.trim().toLowerCase(),
                          )
                            ? t.savedToWatchlist
                            : t.saveSearchBtn}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openAddReminder(searchQuery.trim())}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0D9488] bg-white px-4 py-2.5 text-xs font-semibold text-[#0D9488] hover:bg-teal-50 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{t.addAsDraftBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setRxFilter('all');
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {t.allFilter}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {medicines.map((med) => {
                    const verifiedRx = med.isRxRequired
                      ? findVerifiedPrescriptionFor({ medicineId: med.id, name: med.name })
                      : undefined;
                    const latestRx = med.isRxRequired
                      ? findLatestPrescriptionFor({ medicineId: med.id, name: med.name })
                      : undefined;
                    const isPendingRx = med.isRxRequired && !verifiedRx && latestRx?.status === 'PENDING';
                    const isRejectedRx = med.isRxRequired && !verifiedRx && latestRx?.status === 'REJECTED';
                    const rxVerified = Boolean(verifiedRx);
                    const displayImg = customPhotos[med.id] ?? med.imageUrl;
                    const cond = getMedicineConditions(med, language);
                    const plainLimit = getPlainDosageLimit(med, language);

                    return (
                      <article
                        key={med.id}
                        className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm hover:shadow-md transition-all ${
                          med.isRxRequired ? 'border-amber-200/90 hover:border-amber-400' : 'border-slate-200 hover:border-teal-300'
                        }`}
                      >
                        <MedicineImage
                          src={displayImg}
                          alt={med.name}
                          dosageForm={med.dosageForm}
                          verifyClarity={false}
                          className="h-44 w-full border-b border-slate-100"
                        />
                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-500 truncate">{med.category}</span>
                            {med.isRxRequired ? (
                              rxVerified ? (
                                <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Rx Verified</span>
                                </span>
                              ) : isPendingRx ? (
                                <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  <Hourglass className="h-3 w-3" />
                                  <span>Pending Verification</span>
                                </span>
                              ) : isRejectedRx ? (
                                <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                  <XCircle className="h-3 w-3" />
                                  <span>Rx Rejected</span>
                                </span>
                              ) : (
                                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                  {med.dosageForm}
                                </span>
                              )
                            ) : (
                              <span className="shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-[#0D9488]">
                                OTC
                              </span>
                            )}
                          </div>

                          <h3 className="mt-1.5 font-display text-sm font-bold text-slate-900">{med.name}</h3>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {med.activeIngredient} · {med.strength} · {med.dosageForm}
                          </p>

                          {/* Condition/Disease in Kannada alongside English/Hindi */}
                          <div className="mt-2.5 rounded-xl border border-blue-100 bg-blue-50/50 px-3 py-2 space-y-0.5 flex-1">
                            <p className="text-xs font-semibold text-slate-900 leading-snug">
                              {cond.kannada}
                            </p>
                            {cond.secondary && (
                              <p className="text-[11px] text-slate-600 leading-snug">
                                {cond.secondary}
                              </p>
                            )}
                          </div>

                          {/* Plain, Non-Technical Dosage / Consumption Limit in Bold Red */}
                          <p className="mt-2.5 inline-flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50/80 px-3 py-2 text-xs font-bold text-red-600">
                            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>{plainLimit}</span>
                          </p>

                          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-400 truncate">{med.manufacturer}</span>
                            {isPendingRx && (
                              <button
                                type="button"
                                onClick={() => setTab('prescriptions')}
                                className="text-[10px] font-semibold text-amber-800 hover:underline cursor-pointer"
                              >
                                Review Rx
                              </button>
                            )}
                          </div>

                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleMedicineScheduleClick(med)}
                              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap truncate"
                            >
                              {t.addToSchedule}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMedicineOrderClick(med)}
                              className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#0D9488] hover:bg-teal-700 px-2.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <span className="truncate">{t.orderOnline}</span>
                              <ArrowUpRight className="h-3 w-3 shrink-0" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ==================== STOCK & REFILLS ==================== */}
          {tab === 'stock' && (
            <div className="space-y-6">
              <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
                  <h2 className="text-base font-semibold text-slate-900">{t.activeInventoryTitle}</h2>
                  <div className="flex flex-wrap items-center gap-3">
                    {renderExpiryFilterPills()}
                    <button
                      type="button"
                      onClick={() => openAddReminder()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t.addMedicine}</span>
                    </button>
                  </div>
                </div>
                {filteredInventory.length === 0 ? (
                  <div className="px-6 py-12 text-center text-xs text-slate-500">{t.noStockTitle}</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <th className="px-6 py-3">Medicine</th>
                          <th className="px-4 py-3">{t.expiryDateLabel}</th>
                          <th className="px-4 py-3 text-right">Stock</th>
                          <th className="px-4 py-3 text-right">Alert ≤</th>
                          <th className="px-6 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredInventory.map((r) => {
                          const isLow = r.currentStock <= r.lowStockThreshold;
                          const exp = getExpiryStatus(r.expiryDate, todayISO);
                          const pct = Math.min(100, Math.round((r.currentStock / Math.max(1, r.totalQuantity)) * 100));
                          return (
                            <tr key={r.id} className={exp.state === 'EXPIRED' ? 'bg-red-50/40' : 'hover:bg-slate-50/60'}>
                              <td className="px-6 py-3.5">
                                <div className="flex items-center gap-3">
                                  <MedicineImage
                                    src={r.imageUrl}
                                    alt={r.medicineName}
                                    dosageForm={r.dosageForm}
                                    className="h-9 w-11 rounded-md border border-slate-200 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-slate-900 truncate">{r.medicineName}</p>
                                    <p className="text-xs text-slate-500">
                                      {r.dosage} · {formatFrequency(r.frequency)}
                                    </p>
                                    {r.maxDailyDosage && (
                                      <p className="text-[10px] font-bold text-red-600">{r.maxDailyDosage}</p>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-xs">
                                {r.expiryDate ? (
                                  <div className="space-y-1">
                                    <p className="font-mono text-slate-700">{r.expiryDate}</p>
                                    {renderExpiryBadge(exp.state, exp.daysDiff)}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                <p className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                                  {r.currentStock}{' '}
                                  <span className="font-normal text-slate-400">/ {r.totalQuantity}</span>
                                </p>
                                <div className="mt-1 ml-auto h-1.5 w-24 rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full ${isLow ? 'bg-amber-600' : 'bg-teal-600'}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  max={200}
                                  defaultValue={r.lowStockThreshold}
                                  key={`${r.id}-${r.lowStockThreshold}`}
                                  onBlur={(e) => {
                                    const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                    if (val !== r.lowStockThreshold) {
                                      void handleThresholdUpdate(r, val);
                                    }
                                  }}
                                  className="w-16 rounded-md border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-teal-600 focus:outline-none"
                                />
                              </td>
                              <td className="px-6 py-3.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditReminder(r)}
                                    className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:border-teal-400 hover:text-teal-700 cursor-pointer"
                                    title={`${t.edit} ${r.medicineName}`}
                                    aria-label={`${t.edit} ${r.medicineName}`}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRestock(r, 10)}
                                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer tabular-nums"
                                  >
                                    +10
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReminderOrderClick(r)}
                                    className="rounded-md bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
                                  >
                                    {t.refill}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteReminder(r)}
                                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                    aria-label={`Remove ${r.medicineName}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-6 py-4">
                  <h2 className="text-sm font-semibold text-slate-900">{t.stockActivityTitle}</h2>
                </div>
                {stockLogs.length === 0 ? (
                  <p className="px-6 py-8 text-xs text-slate-500">No stock movements recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {stockLogs.map((sl) => (
                      <div key={sl.id} className="flex items-center justify-between px-6 py-3">
                        <div>
                          <span className="font-medium text-slate-900">{sl.medicineName}</span>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="text-slate-500 capitalize">
                            {sl.reason.toLowerCase().replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-4 tabular-nums">
                          <span className={`font-mono font-semibold ${sl.delta < 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {sl.delta > 0 ? `+${sl.delta}` : sl.delta} ({sl.previousStock} → {sl.newStock})
                          </span>
                          <span className="text-slate-400 hidden sm:inline">
                            {formatDateTimeShort(sl.createdAt)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ==================== ADHERENCE TRACKING & HISTORY ==================== */}
          {tab === 'adherence' && (
            <section className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Adherence Rate</p>
                  <p className="mt-1.5 font-display text-2xl font-bold text-[#0D9488] tabular-nums">
                    {adherenceSummary.adherenceRate}%
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{adherenceSummary.total} logged events</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAdherenceFilter((f) => (f === 'TAKEN' ? 'ALL' : 'TAKEN'))}
                  className={`text-left rounded-2xl border p-4 shadow-sm cursor-pointer transition-all ${
                    adherenceFilter === 'TAKEN' ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Taken</p>
                  <p className="mt-1.5 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                    {adherenceSummary.taken}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setAdherenceFilter((f) => (f === 'SNOOZED' ? 'ALL' : 'SNOOZED'))}
                  className={`text-left rounded-2xl border p-4 shadow-sm cursor-pointer transition-all ${
                    adherenceFilter === 'SNOOZED' ? 'border-amber-400 bg-amber-50/50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Snoozed</p>
                  <p className="mt-1.5 font-display text-2xl font-bold text-amber-700 tabular-nums">
                    {adherenceSummary.snoozed}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setAdherenceFilter((f) => (f === 'SKIPPED' ? 'ALL' : 'SKIPPED'))}
                  className={`text-left rounded-2xl border p-4 shadow-sm cursor-pointer transition-all ${
                    adherenceFilter === 'SKIPPED' ? 'border-slate-400 bg-slate-100' : 'border-slate-200 bg-white'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Skipped</p>
                  <p className="mt-1.5 font-display text-2xl font-bold text-slate-700 tabular-nums">
                    {adherenceSummary.skipped}
                  </p>
                </button>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-6 py-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">Persistent Dose History</h2>
                    <p className="text-xs text-slate-500">Every Taken, Skipped, and Snoozed event with medicine names</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['ALL', 'TAKEN', 'SNOOZED', 'SKIPPED'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setAdherenceFilter(st)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          adherenceFilter === st
                            ? 'bg-[#0D9488] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
                      </button>
                    ))}
                  </div>
                </div>

                {adherenceLoading ? (
                  <div className="px-6 py-10 text-center text-xs text-slate-500">Loading adherence history…</div>
                ) : (() => {
                    const filtered =
                      adherenceFilter === 'ALL'
                        ? adherenceHistory
                        : adherenceHistory.filter((row) => row.status === adherenceFilter);
                    if (filtered.length === 0) {
                      return (
                        <div className="px-6 py-12 text-center">
                          <Activity className="h-8 w-8 mx-auto text-slate-300" />
                          <p className="mt-2 text-sm font-semibold text-slate-900">No logged dose events yet</p>
                          <p className="mt-1 text-xs text-slate-500">
                            Mark a dose Taken, Snoozed, or Skipped on your dashboard to track adherence here.
                          </p>
                        </div>
                      );
                    }
                    return (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                              <th className="px-6 py-3">Medicine</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3">Scheduled</th>
                              <th className="px-6 py-3 text-right">Logged At</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {filtered.map((entry) => (
                              <tr key={entry.id} className="hover:bg-slate-50/60">
                                <td className="px-6 py-3.5 font-semibold text-slate-900">
                                  {entry.medicineName || `Reminder #${entry.reminderId}`}
                                </td>
                                <td className="px-4 py-3.5">
                                  <span
                                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                      entry.status === 'TAKEN'
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : entry.status === 'SNOOZED'
                                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                                    }`}
                                  >
                                    {entry.status === 'TAKEN'
                                      ? 'Taken'
                                      : entry.status === 'SNOOZED'
                                        ? 'Snoozed'
                                        : 'Skipped'}
                                  </span>
                                </td>
                                <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                                  {entry.scheduledDate} · {formatTime12h(entry.scheduledTime)}
                                  {entry.snoozedUntil ? ` (until ${entry.snoozedUntil})` : ''}
                                </td>
                                <td className="px-6 py-3.5 text-right text-xs text-slate-500 tabular-nums">
                                  {formatDateTimeShort(entry.loggedAt)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
              </div>
            </section>
          )}

          {/* ==================== HEALTH RECORDS ==================== */}
          {tab === 'records' && (
            <HealthRecordsPanel
              blurPreviews={privacyPrefs.blurSensitivePreviews}
              onToast={(_type, message) => showToast(message)}
            />
          )}

          {/* ==================== PRESCRIPTIONS ==================== */}
          {tab === 'prescriptions' && (
            <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">{t.navPrescriptions}</h2>
                  <p className="text-xs text-slate-500">Add a prescription or upload a photo for verification</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRxFormError(null);
                      setShowAddRxForm((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{showAddRxForm ? 'Close Form' : 'Add Prescription'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('search')}
                    className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer px-2"
                  >
                    {t.browseCatalog}
                  </button>
                </div>
              </div>

              {showAddRxForm && (
                <form onSubmit={handleAddPrescriptionSubmit} noValidate className="border-b border-slate-200 bg-[#F8FAFC] p-6 space-y-4">
                  {rxFormError && (
                    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                      {rxFormError}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label htmlFor="rx-form-title" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Title / Medicine Name *
                      </label>
                      <input
                        id="rx-form-title"
                        type="text"
                        value={rxFormTitle}
                        onChange={(e) => {
                          setRxFormTitle(e.target.value);
                          setRxFormError(null);
                        }}
                        placeholder="e.g. Amoxicillin 500mg"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="rx-form-doctor" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Doctor Name (optional)
                      </label>
                      <input
                        id="rx-form-doctor"
                        type="text"
                        value={rxFormDoctor}
                        onChange={(e) => setRxFormDoctor(e.target.value)}
                        placeholder="e.g. Dr. Mehta"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="rx-form-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Prescription Date
                      </label>
                      <input
                        id="rx-form-date"
                        type="date"
                        value={rxFormDate}
                        onChange={(e) => setRxFormDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label htmlFor="rx-form-notes" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Notes (optional)
                      </label>
                      <input
                        id="rx-form-notes"
                        type="text"
                        value={rxFormNotes}
                        onChange={(e) => setRxFormNotes(e.target.value)}
                        placeholder="Dosage notes or refill instructions"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => addRxFileRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-teal-600 bg-white px-3.5 py-2 font-semibold text-[#0D9488] hover:bg-teal-50 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{rxFormFile ? 'Change File' : 'Upload Photo / PDF (optional)'}</span>
                      </button>
                      <input
                        ref={addRxFileRef}
                        type="file"
                        accept="application/pdf,image/jpeg,image/png"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          if (file.size > 2 * 1024 * 1024) {
                            setRxFormError('Prescription file must be under 2 MB.');
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === 'string') {
                              setRxFormFile({
                                name: file.name,
                                mimeType: file.type,
                                size: file.size,
                                dataUrl: reader.result,
                              });
                              if (!rxFormTitle.trim()) {
                                setRxFormTitle(file.name.replace(/\.[^/.]+$/, '').slice(0, 80));
                              }
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                      {rxFormFile && (
                        <span className="text-slate-700 truncate max-w-[200px]">{rxFormFile.name}</span>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={rxFormSaving}
                      className="rounded-xl bg-[#0D9488] px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                    >
                      {rxFormSaving ? 'Saving…' : 'Save Prescription'}
                    </button>
                  </div>
                </form>
              )}

              {prescriptions.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <FileText className="h-8 w-8 mx-auto text-slate-300" strokeWidth={1.5} />
                  <p className="mt-2 text-sm font-semibold text-slate-900">{t.noPrescriptionsTitle}</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {prescriptions.map((rx) => (
                    <div
                      key={rx.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4 hover:bg-slate-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {rx.fileMimeType.startsWith('image/') ? (
                          <img
                            src={rx.fileDataUrl}
                            alt={rx.fileName}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className={`h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover bg-slate-50 ${
                              privacyPrefs.blurSensitivePreviews ? 'blur-sm' : ''
                            }`}
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-teal-50 text-[#0D9488]">
                            <FileText className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {rx.medicineNameSnapshot || rx.fileName}
                            </p>
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-medium ${
                                rx.status === 'APPROVED'
                                  ? 'text-emerald-700'
                                  : rx.status === 'REJECTED'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {rx.status === 'APPROVED' && <CheckCircle2 className="h-3.5 w-3.5" />}
                              {rx.status === 'REJECTED' && <XCircle className="h-3.5 w-3.5" />}
                              {rx.status === 'PENDING' && <Hourglass className="h-3.5 w-3.5" />}
                              <span>
                                {rx.status === 'APPROVED'
                                  ? 'Verified'
                                  : rx.status === 'PENDING'
                                    ? 'Pending Verification'
                                    : 'Rejected'}
                              </span>
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 truncate">
                            {rx.fileName} · {(rx.fileSize / 1024).toFixed(1)} KB · {formatDateShort(rx.createdAt)}
                          </p>
                          {(rx.issuedSummary || rx.doctorNotes) && (
                            <p
                              className={`mt-1 text-[11px] leading-snug ${
                                rx.status === 'REJECTED' ? 'text-red-600' : 'text-slate-600'
                              }`}
                            >
                              {rx.issuedSummary || rx.doctorNotes}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {rx.status === 'PENDING' && rx.fileMimeType.startsWith('image/') && (
                          <button
                            type="button"
                            disabled={verifyingRxId === rx.id}
                            onClick={() => void handleVerifyExistingRx(rx)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${verifyingRxId === rx.id ? 'animate-spin' : ''}`} />
                            <span>{verifyingRxId === rx.id ? 'Verifying…' : 'Verify Now'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewRx(rx)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmRx(rx)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/70 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ==================== ORDER HISTORY ==================== */}
          {tab === 'orders' && (
            <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
              <div className="border-b border-slate-100 px-6 py-4">
                <h2 className="font-display text-base font-bold text-slate-900">{t.navOrders}</h2>
              </div>
              {orderLogs.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <History className="h-8 w-8 mx-auto text-slate-300" strokeWidth={1.5} />
                  <p className="mt-2 text-sm font-semibold text-slate-900">{t.noOrdersTitle}</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="px-6 py-3">Medicine</th>
                        <th className="px-4 py-3">Pharmacy Partner</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Ordered At</th>
                        <th className="px-6 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {orderLogs.map((log) => {
                        const st = log.orderStatus || 'Pending';
                        const badgeClass =
                          st === 'Delivered'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : st === 'Cancelled'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : st === 'Dispatched'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : st === 'Processing' || st === 'Confirmed'
                                  ? 'bg-teal-50 text-teal-700 border-teal-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200';
                        return (
                        <tr key={log.id} className="hover:bg-slate-50/50">
                          <td className="px-6 py-3.5 font-medium text-slate-900">
                            <div>{log.medicineName}</div>
                            {log.orderCode && (
                              <div className="font-mono text-[10px] text-slate-400">{log.orderCode}</div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-700">{log.pharmacyPartner}</td>
                          <td className="px-4 py-3.5">
                            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeClass}`}>
                              {st}
                            </span>
                            {log.orderNotes && log.orderNotes !== 'Created from patient pharmacy order flow' && (
                              <p className="mt-0.5 text-[10px] text-slate-500 max-w-[180px] truncate" title={log.orderNotes}>
                                {log.orderNotes}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-500 tabular-nums">
                            {formatDateTimeShort(log.clickedAt)}
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <div className="inline-flex items-center gap-2">
                              <a
                                href={log.redirectUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#0D9488] hover:bg-teal-50"
                              >
                                <span>Re-open</span>
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </a>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmOrder(log)}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/70 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-100 cursor-pointer"
                                aria-label={`Delete ${log.medicineName} order log`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* ==================== SETTINGS HUB ==================== */}
          {tab === 'settings' && (
            <SettingsHub
              user={user}
              reminders={reminders}
              prescriptions={prescriptions}
              orderLogs={orderLogs}
              savedSearches={savedSearches}
              notifPermission={notifPermission}
              notifPrefs={notifPrefs}
              privacyPrefs={privacyPrefs}
              onUserUpdated={onUserUpdated}
              onTestAlarm={() => void handleTestAlarm()}
              onEnableNotifications={enableNotifications}
              onNotifPrefsChange={handleNotifPrefsChange}
              onPrivacyPrefsChange={handlePrivacyPrefsChange}
              onClearLocalData={handleClearLocalData}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar — strictly single-row (Orders, History & Settings live in slide-over drawer) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-5 whitespace-nowrap">
          {navItems
            .filter((item) => item.id !== 'orders' && item.id !== 'settings' && item.id !== 'adherence')
            .map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium transition-colors cursor-pointer min-w-0 ${
                    active ? 'text-[#0D9488]' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={active ? 2.2 : 1.75} />
                  <span className="truncate max-w-full px-0.5">{item.shortLabel}</span>
                  {item.id === 'stock' && (lowStockReminders.length > 0 || totalExpiryAlerts > 0) && (
                    <span className="absolute right-[12%] top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[9px] font-bold text-white tabular-nums">
                      {lowStockReminders.length + totalExpiryAlerts}
                    </span>
                  )}
                </button>
              );
            })}
        </div>
      </nav>

      {/* Delete Prescription Confirmation Modal */}
      {deleteConfirmRx && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-red-200 bg-white p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Delete Prescription?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will permanently remove <strong>{deleteConfirmRx.medicineNameSnapshot || deleteConfirmRx.fileName}</strong> from your account.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingItem}
                onClick={() => setDeleteConfirmRx(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={deletingItem}
                onClick={() => void handleConfirmDeleteRx()}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deletingItem ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Order History Confirmation Modal */}
      {deleteConfirmOrder && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-red-200 bg-white p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Delete Order History Entry?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Remove the pharmacy redirect log for <strong>{deleteConfirmOrder.medicineName}</strong> ({deleteConfirmOrder.pharmacyPartner})?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingItem}
                onClick={() => setDeleteConfirmOrder(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={deletingItem}
                onClick={() => void handleConfirmDeleteOrder()}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deletingItem ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Over-Limit Confirmation Modal */}
      {overLimitConfirm && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-300 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-red-600">{t.confirmOverLimitTitle}</h3>
                <p className="mt-1 text-xs text-slate-700 leading-relaxed">
                  {formatTemplate(t.confirmOverLimitBody, {
                    name: overLimitConfirm.reminder.medicineName,
                    next: overLimitConfirm.nextUnits,
                    max: overLimitConfirm.maxUnits,
                  })}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setOverLimitConfirm(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = overLimitConfirm;
                  setOverLimitConfirm(null);
                  void executeDoseAction(pending.reminder, pending.scheduledTime, 'TAKEN');
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                {t.proceedAnyway}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals & Drawers */}
      <DoseAlarmModal
        alarm={activeAlarm}
        snoozeMinutes={activeSnoozeMinutes}
        soundEnabled={notifPrefs.soundEnabled}
        onToggleMute={handleToggleAlarmMute}
        onMarkTaken={handleAlarmMarkTaken}
        onSnooze={handleAlarmSnooze}
        onDismiss={handleAlarmDismiss}
      />

      <PharmacyOrderDrawer
        target={orderTarget}
        onClose={() => setOrderTarget(null)}
        onOrderLogged={async () => {
          try {
            const ord = await apiFetch<{ logs: OrderRedirectLog[] }>('/api/order-logs');
            setOrderLogs(ord.logs);
          } catch {
            // Quiet refresh
          }
        }}
      />

      <PrescriptionGateModal
        open={Boolean(rxGate)}
        medicine={rxGate?.medicine ?? null}
        actionLabel={rxGate?.intent === 'order' ? t.orderOnline : t.addToSchedule}
        onClose={() => setRxGate(null)}
        onVerified={handleRxVerified}
      />

      <AddReminderModal
        open={addReminderOpen}
        editReminder={editReminder}
        prefillMedicine={prefillMedicine}
        draftMedicineName={draftMedicineName}
        verifiedPrescriptionId={prefillRxId}
        onClose={() => {
          setAddReminderOpen(false);
          setEditReminder(null);
          setDraftMedicineName(null);
        }}
        onCreated={async (rem) => {
          clearAlarmKeysForReminder(rem.id);
          setReminders((prev) => [rem, ...prev]);
          showToast(`Added ${rem.medicineName}.`);
          setTab('schedule');
          const remRefresh = await apiFetch<{ stockLogs: StockLog[] }>(`/api/reminders?date=${todayISO}`);
          setStockLogs(remRefresh.stockLogs);
        }}
        onUpdated={async (rem) => {
          clearAlarmKeysForReminder(rem.id);
          setReminders((prev) => prev.map((item) => (item.id === rem.id ? rem : item)));
          showToast(`${t.saveChanges}: ${rem.medicineName}.`);
          const remRefresh = await apiFetch<{ stockLogs: StockLog[] }>(`/api/reminders?date=${todayISO}`);
          setStockLogs(remRefresh.stockLogs);
        }}
        onDeleted={(id, name) => {
          clearAlarmKeysForReminder(id);
          setReminders((prev) => prev.filter((item) => item.id !== id));
          setDoseLogs((prev) => prev.filter((l) => l.reminderId !== id));
          showToast(`Deleted ${name}.`);
        }}
      />

      {previewRx && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          onClick={() => setPreviewRx(null)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <p className="text-sm font-semibold text-slate-900">{previewRx.fileName}</p>
                <p className="text-xs text-slate-500">
                  {previewRx.medicineNameSnapshot || 'Prescription'} · {previewRx.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRx(null)}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 max-h-[70vh] overflow-y-auto bg-slate-50">
              {previewRx.fileMimeType.startsWith('image/') ? (
                <img
                  src={previewRx.fileDataUrl}
                  alt={previewRx.fileName}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="mx-auto max-h-[60vh] rounded border border-slate-200 bg-white object-contain"
                />
              ) : (
                <div className="rounded border border-slate-200 bg-white p-6 text-center space-y-3">
                  <FileText className="h-10 w-10 mx-auto text-teal-700" strokeWidth={1.5} />
                  <p className="text-sm font-medium text-slate-900">{previewRx.fileName}</p>
                  <a
                    href={previewRx.fileDataUrl}
                    download={previewRx.fileName}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-teal-700"
                  >
                    Download PDF
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 right-5 z-50 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg max-w-sm">
          {toast}
        </div>
      )}
    </div>
  );
}
