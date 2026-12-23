import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Volume2,
  UserCircle2,
  ShieldCheck,
  BellRing,
  KeyRound,
  Upload,
  Trash2,
  Download,
  CheckCircle2,
  AlertTriangle,
  Camera,
  HardDrive,
  Bell,
  Moon,
  Play,
  Lock,
  Mail,
  Loader2,
  ExternalLink,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { AppUser, OrderRedirectLog, Prescription, Reminder, SavedMedicineSearch } from '../types.ts';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import { playTonePreview } from '../lib/alarm.ts';
import { useLanguage } from '../lib/i18n.ts';
import {
  type AlarmTone,
  type NotificationPrefs,
  type PrivacyPrefs,
} from '../lib/preferences.ts';
import { PhoneInput } from './PhoneInput.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { detectDefaultCountryCode } from '../lib/phone.ts';
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { auth } from '../lib/firebase.ts';
import {
  MAX_USER_AGE,
  formatPasswordViolationsError,
  normalizePhoneInput,
  validateAge,
  validatePasswordPolicy,
  validatePhone,
  validateUsername,
} from '../lib/validation.ts';

type SettingsSection = 'notifications' | 'profile' | 'privacy' | 'permissions';

interface SettingsHubProps {
  user: AppUser;
  reminders: Reminder[];
  prescriptions: Prescription[];
  orderLogs: OrderRedirectLog[];
  savedSearches: SavedMedicineSearch[];
  notifPermission: string;
  notifPrefs: NotificationPrefs;
  privacyPrefs: PrivacyPrefs;
  onUserUpdated: (user: AppUser) => void;
  onTestAlarm: () => void;
  onEnableNotifications: () => Promise<void>;
  onNotifPrefsChange: (prefs: NotificationPrefs) => void;
  onPrivacyPrefsChange: (prefs: PrivacyPrefs) => void;
  onClearLocalData: () => void;
  onToast: (msg: string) => void;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const SNOOZE_OPTIONS = [5, 10, 15, 30];

function splitPhone(raw: string | null | undefined): { code: string; digits: string } {
  const defaultCode = detectDefaultCountryCode();
  if (!raw) return { code: defaultCode, digits: '' };
  const parsed = normalizePhoneInput(raw, defaultCode);
  return { code: parsed.countryCode, digits: parsed.digits };
}

export function SettingsHub({
  user,
  reminders,
  prescriptions,
  orderLogs,
  savedSearches,
  notifPermission,
  notifPrefs,
  privacyPrefs,
  onUserUpdated,
  onTestAlarm,
  onEnableNotifications,
  onNotifPrefsChange,
  onPrivacyPrefsChange,
  onClearLocalData,
  onToast,
}: SettingsHubProps) {
  const { language, setLanguage } = useLanguage();
  const [section, setSection] = useState<SettingsSection>('notifications');

  // Personal details form state
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const initialPhone = splitPhone(user.phone);
  const initialEmergency = splitPhone(user.patientProfile?.emergencyContact);
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username || '');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [usernameMsg, setUsernameMsg] = useState<string | null>(null);
  const [phoneCode, setPhoneCode] = useState(initialPhone.code);
  const [phoneDigits, setPhoneDigits] = useState(initialPhone.digits);
  const [age, setAge] = useState(user.patientProfile?.age != null ? String(user.patientProfile.age) : '');
  const [bloodGroup, setBloodGroup] = useState(user.patientProfile?.bloodGroup || 'O+');
  const [allergies, setAllergies] = useState(user.patientProfile?.allergies || '');
  const [emergencyCode, setEmergencyCode] = useState(initialEmergency.code);
  const [emergencyDigits, setEmergencyDigits] = useState(initialEmergency.digits);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Email verification resend state
  const [resendingVerify, setResendingVerify] = useState(false);
  const [verifyCooldownSec, setVerifyCooldownSec] = useState(0);
  const [verifyFeedback, setVerifyFeedback] = useState<{ message: string; url?: string } | null>(null);

  // Privacy & Security state
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmNewPw, setShowConfirmNewPw] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [sendingResetLink, setSendingResetLink] = useState(false);
  const [resetLinkMsg, setResetLinkMsg] = useState<{ message: string; url?: string } | null>(null);
  const [pwTouched, setPwTouched] = useState(false);

  // Privacy re-authentication gate state
  const [pendingPrivacyAction, setPendingPrivacyAction] = useState<(() => void) | null>(null);
  const [gatePassword, setGatePassword] = useState('');
  const [gateShowPw, setGateShowPw] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateVerifying, setGateVerifying] = useState(false);

  const hasPassword = Boolean(user.hasPassword);

  const runWithPrivacyPasswordGate = (action: () => void) => {
    if (!hasPassword) {
      action();
      return;
    }
    setGatePassword('');
    setGateError(null);
    setGateShowPw(false);
    setPendingPrivacyAction(() => action);
  };

  const handleConfirmPrivacyGate = async (e: FormEvent) => {
    e.preventDefault();
    setGateError(null);
    if (!gatePassword) {
      setGateError('Please enter your current password.');
      return;
    }
    setGateVerifying(true);
    try {
      const fbUser = auth.currentUser;
      const usesFbPassword = Boolean(
        fbUser &&
          fbUser.email &&
          fbUser.providerData.some((p) => p.providerId === 'password'),
      );
      if (usesFbPassword && fbUser && fbUser.email) {
        const cred = EmailAuthProvider.credential(fbUser.email, gatePassword);
        await reauthenticateWithCredential(fbUser, cred);
      } else {
        await apiFetch<{ verified: boolean }>('/api/auth/verify-password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword: gatePassword }),
        });
      }
      const actionToRun = pendingPrivacyAction;
      setPendingPrivacyAction(null);
      setGatePassword('');
      if (actionToRun) actionToRun();
    } catch (err) {
      const msg =
        err instanceof Error &&
        (err.message.includes('wrong-password') || err.message.includes('invalid-credential'))
          ? 'Current password is incorrect.'
          : err instanceof Error
            ? err.message
            : 'Current password is incorrect.';
      setGateError(msg);
    } finally {
      setGateVerifying(false);
    }
  };

  // Permissions state
  const [cameraState, setCameraState] = useState<'unknown' | 'granted' | 'denied' | 'unsupported'>('unknown');
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [storageUsageText, setStorageUsageText] = useState<string | null>(null);
  const [alarmCheckStatus, setAlarmCheckStatus] = useState<string | null>(null);

  useEffect(() => {
    setName(user.name);
    setUsername(user.username || '');
    const ph = splitPhone(user.phone);
    setPhoneCode(ph.code);
    setPhoneDigits(ph.digits);
    setAge(user.patientProfile?.age != null ? String(user.patientProfile.age) : '');
    setBloodGroup(user.patientProfile?.bloodGroup || 'O+');
    setAllergies(user.patientProfile?.allergies || '');
    const em = splitPhone(user.patientProfile?.emergencyContact);
    setEmergencyCode(em.code);
    setEmergencyDigits(em.digits);
    setAvatarUrl(user.avatarUrl);
    setAvatarFailed(false);
  }, [user]);

  useEffect(() => {
    const trimmed = username.trim();
    if (!trimmed || trimmed.toLowerCase() === (user.username || '').toLowerCase()) {
      setUsernameStatus('idle');
      setUsernameMsg(null);
      return;
    }
    const local = validateUsername(trimmed);
    if (!local.valid) {
      setUsernameStatus('invalid');
      setUsernameMsg(local.error || 'Invalid username.');
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ available: boolean; valid: boolean; error: string | null }>(
          `/api/auth/check-username?username=${encodeURIComponent(trimmed)}&excludeUserId=${user.id}`,
          {},
          { requireAuth: false },
        );
        if (cancelled) return;
        if (!res.valid) {
          setUsernameStatus('invalid');
          setUsernameMsg(res.error || 'Invalid username.');
        } else if (!res.available) {
          setUsernameStatus('taken');
          setUsernameMsg(res.error || 'Username already taken');
        } else {
          setUsernameStatus('available');
          setUsernameMsg('Username available');
        }
      } catch {
        if (!cancelled) setUsernameStatus('idle');
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, user.id, user.username]);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('unsupported');
    } else if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((res) => {
          if (res.state === 'granted') setCameraState('granted');
          else if (res.state === 'denied') setCameraState('denied');
          else setCameraState('unknown');
        })
        .catch(() => setCameraState('unknown'));
    }

    if (navigator.storage) {
      if (navigator.storage.persisted) {
        navigator.storage.persisted().then(setStoragePersisted).catch(() => {});
      }
      if (navigator.storage.estimate) {
        navigator.storage
          .estimate()
          .then((est) => {
            const usedMb = ((est.usage ?? 0) / (1024 * 1024)).toFixed(2);
            const quotaMb = ((est.quota ?? 0) / (1024 * 1024)).toFixed(0);
            setStorageUsageText(`${usedMb} MB used of ${quotaMb} MB`);
          })
          .catch(() => {});
      }
    }
  }, []);

  const initials = (name || user.name || 'P')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleAvatarPicked = (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileError('Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 1_200_000) {
      setProfileError('Profile picture must be under 1.2 MB.');
      return;
    }
    setProfileError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatarUrl(reader.result);
        setAvatarFailed(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (name.trim().length < 2) {
      setProfileError('Name must be at least 2 characters.');
      return;
    }
    if (username.trim()) {
      const uCheck = validateUsername(username);
      if (!uCheck.valid) {
        setProfileError(uCheck.error || 'Invalid username.');
        return;
      }
      if (usernameStatus === 'taken') {
        setProfileError('Username already taken');
        return;
      }
    }
    if (phoneDigits) {
      const phCheck = validatePhone(phoneDigits, phoneCode);
      if (!phCheck.valid) {
        setProfileError(phCheck.error || 'Please enter a valid mobile number.');
        return;
      }
    }
    const ageCheck = validateAge(age.trim());
    if (!ageCheck.valid) {
      setProfileError(ageCheck.error || `Age must be between 0 and ${MAX_USER_AGE}.`);
      return;
    }
    if (emergencyDigits) {
      const emCheck = validatePhone(emergencyDigits, emergencyCode);
      if (!emCheck.valid) {
        setProfileError(`Emergency contact: ${emCheck.error || 'Please enter a valid mobile number.'}`);
        return;
      }
    }
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: AppUser }>('/api/patient/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim() || undefined,
          countryCode: phoneCode,
          phone: phoneDigits ? `${phoneCode}${phoneDigits}` : null,
          age: age.trim() === '' ? null : Number(age),
          bloodGroup,
          allergies: allergies.trim() || null,
          emergencyCountryCode: emergencyCode,
          emergencyContact: emergencyDigits ? `${emergencyCode}${emergencyDigits}` : null,
          avatarUrl,
        }),
      });
      if (res.user) {
        onUserUpdated(res.user);
      }
      onToast('Personal details saved.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  useEffect(() => {
    if (verifyCooldownSec <= 0) return;
    const t = window.setTimeout(() => setVerifyCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [verifyCooldownSec]);

  const handleResendVerification = async () => {
    if (verifyCooldownSec > 0) return;
    setResendingVerify(true);
    setVerifyFeedback(null);
    try {
      const res = await apiFetch<{ message: string; verificationPreviewUrl?: string; retryAfterSeconds?: number }>(
        '/api/auth/resend-verification',
        { method: 'POST' },
      );
      setVerifyFeedback({ message: res.message, url: res.verificationPreviewUrl });
      if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
        setVerifyCooldownSec(res.retryAfterSeconds);
      }
    } catch (err) {
      setVerifyFeedback({ message: err instanceof Error ? err.message : 'Unable to resend verification.' });
    } finally {
      setResendingVerify(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    setPwTouched(true);
    if (hasPassword && !currentPassword) {
      setPwError('Please enter your current password.');
      return;
    }
    const violationErr = formatPasswordViolationsError(newPassword);
    if (violationErr) {
      setPwError(violationErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('New password and confirm password do not match.');
      return;
    }
    if (hasPassword && currentPassword && newPassword === currentPassword) {
      setPwError('New password must be different from your current password.');
      return;
    }
    setChangingPw(true);
    try {
      const fbUser = auth.currentUser;
      const usesFbPassword = Boolean(
        hasPassword &&
          fbUser &&
          fbUser.email &&
          fbUser.providerData.some((p) => p.providerId === 'password'),
      );
      if (usesFbPassword && fbUser && fbUser.email) {
        const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
        await reauthenticateWithCredential(fbUser, cred);
      }

      const res = await apiFetch<{
        changed: boolean;
        hasPassword?: boolean;
        token?: string;
        refreshToken?: string;
        message: string;
      }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: hasPassword ? currentPassword : '',
            newPassword,
            confirmPassword: confirmNewPassword,
          }),
        },
      );
      if (res.token) {
        setSessionToken(res.token, res.refreshToken ?? null);
      }
      setPwSuccess(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwTouched(false);
      setShowCurrentPw(false);
      setShowNewPw(false);
      setShowConfirmNewPw(false);
      if (res.hasPassword || !hasPassword) {
        onUserUpdated({ ...user, hasPassword: true });
      }
      onToast(hasPassword ? 'Password updated.' : 'Password set.');
    } catch (err) {
      const msg =
        err instanceof Error &&
        (err.message.includes('wrong-password') || err.message.includes('invalid-credential'))
          ? 'Current password is incorrect.'
          : err instanceof Error
            ? err.message
            : 'Could not change password.';
      setPwError(msg);
    } finally {
      setChangingPw(false);
    }
  };

  const handleRequestResetLink = async () => {
    setSendingResetLink(true);
    setResetLinkMsg(null);
    try {
      const res = await apiFetch<{ message: string; resetPreviewUrl?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: JSON.stringify({ email: user.email }) },
        { requireAuth: false },
      );
      setResetLinkMsg({ message: res.message, url: res.resetPreviewUrl });
    } catch (err) {
      setResetLinkMsg({ message: err instanceof Error ? err.message : 'Could not send reset link.' });
    } finally {
      setSendingResetLink(false);
    }
  };

  const handleExportData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      patient: {
        name: user.name,
        email: user.email,
        phone: user.phone,
        profile: user.patientProfile,
      },
      reminders,
      prescriptions: prescriptions.map(({ fileDataUrl: _omit, ...rest }) => rest),
      orderLogs,
      savedSearches,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medibridge-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast('Your health data JSON export has downloaded.');
  };

  const requestCameraPermission = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('unsupported');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((track) => track.stop());
      setCameraState('granted');
      onToast('Camera access verified for tablet and prescription scans.');
    } catch {
      setCameraState('denied');
      onToast('Camera permission denied. You can still upload saved photos.');
    }
  };

  const requestPersistentStorage = async () => {
    if (!navigator.storage || !navigator.storage.persist) {
      onToast('Browser file storage is ready for uploads.');
      return;
    }
    try {
      const granted = await navigator.storage.persist();
      setStoragePersisted(granted);
      onToast(granted ? 'Persistent browser storage enabled.' : 'Standard storage mode active.');
    } catch {
      onToast('Could not change browser storage persistence.');
    }
  };

  const handleRunTestAlarmCheck = async () => {
    if ('Notification' in window && Notification.permission === 'default') {
      await onEnableNotifications();
    }
    onTestAlarm();
    const browserStatus =
      notifPermission === 'granted'
        ? 'Browser notification sent'
        : notifPermission === 'denied'
          ? 'Browser notifications blocked (enable in browser settings)'
          : 'In-app sound alarm triggered';
    setAlarmCheckStatus(`${browserStatus} · Tone: ${notifPrefs.tone} · Snooze: ${notifPrefs.snoozeMinutes} min`);
  };

  const sections: Array<{ id: SettingsSection; label: string; icon: typeof Volume2 }> = [
    { id: 'notifications', label: 'Notifications & Alarms', icon: BellRing },
    { id: 'profile', label: 'Personal Details', icon: UserCircle2 },
    { id: 'privacy', label: 'Privacy & Security', icon: ShieldCheck },
    { id: 'permissions', label: 'Permissions', icon: KeyRound },
  ];

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        {sections.map((s) => {
          const Icon = s.icon;
          const active = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0D9488] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{s.label}</span>
            </button>
          );
        })}
      </div>

      {/* Personal, Privacy, Notifications & Alarms, Permissions sections below */}

      {/* SECTION 2: PERSONAL DETAILS */}
      {section === 'profile' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <form onSubmit={handleSaveProfile} className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-5 border-b border-slate-100">
              <div className="relative h-20 w-20 shrink-0 rounded-2xl overflow-hidden border-2 border-teal-200 bg-gradient-to-br from-[#0D9488] to-emerald-600 flex items-center justify-center shadow-sm">
                {avatarUrl && !avatarFailed ? (
                  <img
                    src={avatarUrl}
                    alt={name || user.name}
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="font-display text-2xl font-bold text-white">{initials}</span>
                )}
              </div>

              <div className="space-y-2">
                <h2 className="font-display text-lg font-bold text-slate-900">Personal Details</h2>
                <p className="text-xs text-slate-500">Upload a clear profile picture (JPEG, PNG, or WebP, max 1.2 MB).</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{avatarUrl ? 'Change Photo' : 'Upload Photo'}</span>
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarUrl(null);
                        setAvatarFailed(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      <span>Remove</span>
                    </button>
                  )}
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      handleAvatarPicked(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>
            </div>

            {profileError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                {profileError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Username (starts with letter, unique)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. aarav_01"
                    className={`w-full rounded-xl border bg-[#F8FAFC] px-3.5 py-2.5 pr-9 text-sm text-slate-900 focus:bg-white focus:outline-none ${
                      usernameStatus === 'taken' || usernameStatus === 'invalid'
                        ? 'border-red-400'
                        : usernameStatus === 'available'
                          ? 'border-emerald-500'
                          : 'border-slate-300 focus:border-[#0D9488]'
                    }`}
                  />
                  {usernameStatus === 'checking' && (
                    <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-slate-400" />
                  )}
                </div>
                {usernameMsg && (
                  <p
                    className={`mt-1 text-[11px] font-medium ${
                      usernameStatus === 'available' ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {usernameMsg}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email (read-only)</label>
                <input
                  type="email"
                  disabled
                  value={user.email}
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm text-slate-500 cursor-not-allowed"
                />
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  {user.emailVerified ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Unverified
                      </span>
                      <button
                        type="button"
                        disabled={resendingVerify || verifyCooldownSec > 0}
                        onClick={() => void handleResendVerification()}
                        className="font-semibold text-[#0D9488] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {resendingVerify
                          ? 'Sending…'
                          : verifyCooldownSec > 0
                            ? `Resend in ${verifyCooldownSec}s`
                            : 'Send verification link'}
                      </button>
                    </>
                  )}
                </div>
                {verifyFeedback && (
                  <p className="mt-1 text-[11px] text-slate-600">
                    {verifyFeedback.message}{' '}
                    {verifyFeedback.url && (
                      <a href={verifyFeedback.url} className="font-semibold text-[#0D9488] underline">
                        Verify now
                      </a>
                    )}
                  </p>
                )}
              </div>
              <div>
                <PhoneInput
                  id="settings-phone"
                  name="phone"
                  label="Mobile Number (10 digits)"
                  countryCode={phoneCode}
                  onCountryCodeChange={setPhoneCode}
                  digits={phoneDigits}
                  onDigitsChange={setPhoneDigits}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Age (max {MAX_USER_AGE})</label>
                <input
                  type="number"
                  min={0}
                  max={MAX_USER_AGE}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder={`0–${MAX_USER_AGE}`}
                  className="w-full rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Blood Group</label>
                <select
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                >
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Known Allergies</label>
              <input
                type="text"
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
                placeholder="e.g., Penicillin, Sulfa drugs, Peanuts (leave blank if none)"
                className="w-full rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="max-w-md">
              <PhoneInput
                id="settings-emergency"
                name="emergencyContact"
                label="Emergency Contact (10 digits)"
                countryCode={emergencyCode}
                onCountryCodeChange={setEmergencyCode}
                digits={emergencyDigits}
                onDigitsChange={setEmergencyDigits}
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-xl bg-[#0D9488] px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer shadow-sm"
              >
                {savingProfile ? 'Saving…' : 'Save Personal Details'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* SECTION 3: PRIVACY DETAILS */}
      {section === 'privacy' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">Privacy &amp; Data Controls</h2>
            <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
              Your medication schedules, prescriptions, and profile stay linked solely to your authenticated patient account in our PostgreSQL database. Uploaded prescription/tablet scans are checked strictly for readability and authenticity and are never retained on external model servers.
            </p>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {([
              {
                key: 'storeSearchHistory' as const,
                title: 'Save recent medicine searches on this device',
                desc: 'Keeps your last few symptom or medicine queries for quick one-tap lookup.',
              },
              {
                key: 'blurSensitivePreviews' as const,
                title: 'Blur prescription thumbnails until clicked',
                desc: 'Adds extra screen privacy when opening MediBridge in public spaces.',
              },
              {
                key: 'analyticsOptIn' as const,
                title: 'Share anonymous reliability metrics',
                desc: 'Disabled by default — helps improve app stability without any personal health data.',
              },
            ]).map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-4 p-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  <p className="text-xs text-slate-500">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={privacyPrefs[item.key]}
                  onClick={() =>
                    runWithPrivacyPasswordGate(() => {
                      onPrivacyPrefsChange({
                        ...privacyPrefs,
                        [item.key]: !privacyPrefs[item.key],
                      });
                      onToast('Privacy setting updated.');
                    })
                  }
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                    privacyPrefs[item.key] ? 'bg-[#0D9488]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      privacyPrefs[item.key] ? 'left-[22px]' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 flex flex-col justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Export Health Records</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Download your profile, reminders, saved searches, order history, and prescription metadata as JSON.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportData}
                className="w-fit inline-flex items-center gap-1.5 rounded-xl border border-teal-600 bg-white px-4 py-2 text-xs font-semibold text-[#0D9488] hover:bg-teal-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>
            </div>

            <div className="rounded-xl border border-red-200 bg-red-50/40 p-4 flex flex-col justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-red-700">Clear Local Browser Data</h3>
                <p className="mt-1 text-xs text-red-600/90">
                  Clears recent searches, custom cached photos, and triggered alarm history from this browser only. Your cloud database records remain safe.
                </p>
              </div>
              {confirmClearLocal ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearLocalData();
                      setConfirmClearLocal(false);
                    }}
                    className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearLocal(false)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearLocal(true)}
                  className="w-fit inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Local Cache</span>
                </button>
              )}
            </div>
          </div>

          {/* Integrated Security Section (Change Password & Single-Use Reset Link) */}
          <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488]">
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">Account Security &amp; Password</h3>
                  <p className="text-xs text-slate-500">
                    Update your password or request a single-use reset link.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={sendingResetLink}
                onClick={() => void handleRequestResetLink()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>{sendingResetLink ? 'Generating…' : 'Email Reset Link'}</span>
              </button>
            </div>

            {resetLinkMsg && (
              <div className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900 flex flex-wrap items-center justify-between gap-2">
                <span>{resetLinkMsg.message}</span>
                {resetLinkMsg.url && (
                  <a
                    href={resetLinkMsg.url}
                    className="inline-flex items-center gap-1 font-semibold text-[#0D9488] underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Open Reset Page
                  </a>
                )}
              </div>
            )}

            {pwError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>{pwSuccess}</span>
              </div>
            )}

            {!hasPassword && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-900">
                No password is set on this account yet (e.g., Google sign-in). You can set a password directly below without entering a current password.
              </div>
            )}

            <form
              onSubmit={handleChangePassword}
              className={`grid grid-cols-1 gap-3 ${hasPassword ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}
            >
              {hasPassword && (
                <div>
                  <label htmlFor="settings-current-pw" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      id="settings-current-pw"
                      type={showCurrentPw ? 'text' : 'password'}
                      name="currentPassword"
                      required
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setPwError(null);
                      }}
                      placeholder="Enter current password"
                      className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-sm focus:border-[#0D9488] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((prev) => !prev)}
                      aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                      aria-pressed={showCurrentPw}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-500 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40 cursor-pointer"
                    >
                      {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="settings-new-pw" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="settings-new-pw"
                    type={showNewPw ? 'text' : 'password'}
                    name="newPassword"
                    required
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setPwError(null);
                    }}
                    onBlur={() => {
                      if (newPassword) setPwTouched(true);
                    }}
                    placeholder="Enter new password"
                    className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-sm focus:border-[#0D9488] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((prev) => !prev)}
                    aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                    aria-pressed={showNewPw}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-500 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40 cursor-pointer"
                  >
                    {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="settings-confirm-pw" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    id="settings-confirm-pw"
                    type={showConfirmNewPw ? 'text' : 'password'}
                    name="confirmNewPassword"
                    required
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => {
                      setConfirmNewPassword(e.target.value);
                      setPwError(null);
                    }}
                    placeholder="Confirm new password"
                    className={`w-full rounded-xl border bg-white pl-3.5 pr-10 py-2.5 text-sm focus:outline-none ${
                      confirmNewPassword && confirmNewPassword !== newPassword
                        ? 'border-red-300 focus:border-red-400'
                        : 'border-slate-300 focus:border-[#0D9488]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmNewPw((prev) => !prev)}
                    aria-label={showConfirmNewPw ? 'Hide confirm password' : 'Show confirm password'}
                    aria-pressed={showConfirmNewPw}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-500 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40 cursor-pointer"
                  >
                    {showConfirmNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className={`${hasPassword ? 'md:col-span-3' : 'md:col-span-2'} flex flex-wrap items-center justify-between gap-3 pt-1`}>
                <span className="text-[11px] min-h-[16px]">
                  {hasPassword && currentPassword && newPassword && newPassword === currentPassword ? (
                    <span className="font-medium text-red-600">New password must be different from your current password.</span>
                  ) : confirmNewPassword && confirmNewPassword !== newPassword ? (
                    <span className="font-medium text-red-600">New password and confirm password do not match.</span>
                  ) : pwTouched && newPassword && !validatePasswordPolicy(newPassword).valid ? (
                    <span className="font-medium text-red-600">{formatPasswordViolationsError(newPassword)}</span>
                  ) : null}
                </span>
                <button
                  type="submit"
                  disabled={changingPw}
                  className="rounded-xl bg-[#0D9488] px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {changingPw ? 'Updating…' : hasPassword ? 'Change Password' : 'Set Password'}
                </button>
              </div>
            </form>
          </div>

          {/* Current Password Re-auth Modal for Privacy Changes */}
          {pendingPrivacyAction && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
              onClick={() => setPendingPrivacyAction(null)}
            >
              <form
                onSubmit={handleConfirmPrivacyGate}
                noValidate
                className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488]">
                    <Lock className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">Confirm Identity</h3>
                    <p className="text-xs text-slate-500">Enter your current password to update privacy settings.</p>
                  </div>
                </div>
                {gateError && (
                  <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {gateError}
                  </div>
                )}
                <div className="relative">
                  <input
                    type={gateShowPw ? 'text' : 'password'}
                    autoFocus
                    autoComplete="current-password"
                    value={gatePassword}
                    onChange={(e) => {
                      setGatePassword(e.target.value);
                      setGateError(null);
                    }}
                    placeholder="Current password"
                    className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-sm focus:border-[#0D9488] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setGateShowPw((p) => !p)}
                    aria-label={gateShowPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {gateShowPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingPrivacyAction(null)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={gateVerifying}
                    className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                  >
                    {gateVerifying ? 'Verifying…' : 'Verify & Update'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      )}

      {/* SECTION: NOTIFICATIONS & ALARMS (includes Test Alarm preview) */}
      {section === 'notifications' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Notifications &amp; Alarms</h2>
              <p className="text-xs text-slate-500">Test your alarm chime, manage browser alerts, and customize snooze and quiet hours.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600">Language:</span>
              <LanguageSwitcher value={language} onChange={setLanguage} compact />
            </div>
          </div>

          {/* Test Alarm Preview Card */}
          <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-slate-900">Test Alarm</h3>
                <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
                  Preview the full alarm modal, Web Audio chime, and browser notification check without creating a dose log or changing medicine stock.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRunTestAlarmCheck()}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0D9488] to-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:from-teal-700 hover:to-emerald-700 shadow-md shadow-teal-900/10 cursor-pointer whitespace-nowrap"
              >
                <Volume2 className="h-4 w-4" />
                <span>Test Alarm</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
                <p className="text-[11px] font-medium text-slate-500">Selected Alarm Tone</p>
                <p className="text-sm font-bold capitalize text-slate-900">{notifPrefs.tone}</p>
                <button
                  type="button"
                  onClick={() => playTonePreview(notifPrefs.tone)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                >
                  <Play className="h-3 w-3" />
                  <span>Play chime preview</span>
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
                <p className="text-[11px] font-medium text-slate-500">Browser Notifications</p>
                <p
                  className={`text-sm font-bold ${
                    notifPermission === 'granted'
                      ? 'text-emerald-700'
                      : notifPermission === 'denied'
                        ? 'text-red-600'
                        : 'text-amber-700'
                  }`}
                >
                  {notifPermission === 'granted'
                    ? 'Allowed'
                    : notifPermission === 'denied'
                      ? 'Blocked'
                      : notifPermission === 'unsupported'
                        ? 'Unsupported'
                        : 'Not Yet Enabled'}
                </p>
                {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={() => void onEnableNotifications()}
                    className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                  >
                    Request permission
                  </button>
                )}
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1">
                <p className="text-[11px] font-medium text-slate-500">Snooze Interval</p>
                <p className="text-sm font-bold text-slate-900">{notifPrefs.snoozeMinutes} minutes</p>
                <p className="text-[11px] text-slate-500">
                  Quiet hours: {notifPrefs.quietHoursEnabled ? `${notifPrefs.quietStart}–${notifPrefs.quietEnd}` : 'Off'}
                </p>
              </div>
            </div>

            {alarmCheckStatus && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-xs font-medium text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{alarmCheckStatus}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Sound Toggle & Tone Picker */}
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Reminder Sound</p>
                  <p className="text-xs text-slate-500">Play gentle audio when a dose alarm rings</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={notifPrefs.soundEnabled}
                  onClick={() =>
                    onNotifPrefsChange({ ...notifPrefs, soundEnabled: !notifPrefs.soundEnabled })
                  }
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                    notifPrefs.soundEnabled ? 'bg-[#0D9488]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      notifPrefs.soundEnabled ? 'left-[22px]' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Chime Style</p>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'calm' as AlarmTone, label: 'Calm Chime' },
                    { id: 'pulse' as AlarmTone, label: 'Gentle Pulse' },
                    { id: 'bell' as AlarmTone, label: 'Soft Bell' },
                  ]).map((tone) => (
                    <button
                      key={tone.id}
                      type="button"
                      onClick={() => {
                        onNotifPrefsChange({ ...notifPrefs, tone: tone.id });
                        playTonePreview(tone.id);
                      }}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                        notifPrefs.tone === tone.id
                          ? 'border-[#0D9488] bg-teal-50 text-[#0D9488]'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {tone.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Snooze & Quiet Hours */}
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-900 mb-2">Snooze Interval</label>
                <div className="grid grid-cols-4 gap-2">
                  {SNOOZE_OPTIONS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => onNotifPrefsChange({ ...notifPrefs, snoozeMinutes: mins })}
                      className={`rounded-xl border py-2 text-xs font-semibold transition-all cursor-pointer ${
                        notifPrefs.snoozeMinutes === mins
                          ? 'border-[#0D9488] bg-[#0D9488] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-teal-300'
                      }`}
                    >
                      {mins} min
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Moon className="h-4 w-4 text-slate-600" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Quiet Hours</p>
                      <p className="text-[11px] text-slate-500">Mute chime sound during sleep (modal still appears)</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifPrefs.quietHoursEnabled}
                    onClick={() =>
                      onNotifPrefsChange({
                        ...notifPrefs,
                        quietHoursEnabled: !notifPrefs.quietHoursEnabled,
                      })
                    }
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                      notifPrefs.quietHoursEnabled ? 'bg-[#0D9488]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        notifPrefs.quietHoursEnabled ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>

                {notifPrefs.quietHoursEnabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">From</label>
                      <input
                        type="time"
                        value={notifPrefs.quietStart}
                        onChange={(e) => onNotifPrefsChange({ ...notifPrefs, quietStart: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Until</label>
                      <input
                        type="time"
                        value={notifPrefs.quietEnd}
                        onChange={(e) => onNotifPrefsChange({ ...notifPrefs, quietEnd: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 5: PERMISSIONS */}
      {section === 'permissions' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">Device &amp; Browser Permissions</h2>
            <p className="text-xs text-slate-500">Check live status and request access for notifications, camera scanning, and file storage.</p>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {/* Browser Notifications */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488]">
                  <Bell className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Browser Notifications</p>
                  <p className="text-xs text-slate-500">Required to pop up medication reminders even when switching tabs.</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold ${
                    notifPermission === 'granted'
                      ? 'bg-emerald-50 text-emerald-700'
                      : notifPermission === 'denied'
                        ? 'bg-red-50 text-red-700'
                        : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {notifPermission === 'granted' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                  <span>
                    {notifPermission === 'granted'
                      ? 'Granted'
                      : notifPermission === 'denied'
                        ? 'Blocked'
                        : notifPermission === 'unsupported'
                          ? 'Unsupported'
                          : 'Prompt Needed'}
                  </span>
                </span>
                {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={() => void onEnableNotifications()}
                    className="rounded-xl bg-[#0D9488] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    Allow
                  </button>
                )}
              </div>
            </div>

            {/* Camera Access */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Camera Access</p>
                  <p className="text-xs text-slate-500">Used when capturing tablet strips or paper prescriptions directly on mobile.</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold ${
                    cameraState === 'granted'
                      ? 'bg-emerald-50 text-emerald-700'
                      : cameraState === 'denied'
                        ? 'bg-red-50 text-red-700'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {cameraState === 'granted'
                    ? 'Granted'
                    : cameraState === 'denied'
                      ? 'Blocked'
                      : cameraState === 'unsupported'
                        ? 'Upload Only'
                        : 'Not Checked'}
                </span>
                {cameraState !== 'granted' && cameraState !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={() => void requestCameraPermission()}
                    className="rounded-xl bg-[#0D9488] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    Request
                  </button>
                )}
              </div>
            </div>

            {/* Storage / File Access */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Storage &amp; File Access</p>
                  <p className="text-xs text-slate-500">
                    Allows uploading prescriptions and storing local preferences.
                    {storageUsageText ? ` (${storageUsageText})` : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{storagePersisted ? 'Persistent' : 'Active'}</span>
                </span>
                {!storagePersisted && (
                  <button
                    type="button"
                    onClick={() => void requestPersistentStorage()}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Persist
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
