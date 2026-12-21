import { useState, type FormEvent } from 'react';
import type { AppUser } from '../types.ts';
import { apiFetch } from '../lib/api.ts';
import { detectDefaultCountryCode } from '../lib/phone.ts';
import { MAX_USER_AGE, validateAge, validatePhone, validateUsername } from '../lib/validation.ts';
import { useLanguage } from '../lib/i18n.ts';
import { PhoneInput } from './PhoneInput.tsx';
import { BrandLogo } from './BrandLogo.tsx';

interface OnboardingModalProps {
  firebaseUser: { uid: string; email: string; name: string };
  onComplete: (user: AppUser) => void;
  onCancel: () => void;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export function OnboardingModal({
  firebaseUser,
  onComplete,
  onCancel,
}: OnboardingModalProps) {
  const { language, t } = useLanguage();
  const [name, setName] = useState(firebaseUser.name || '');
  const [username, setUsername] = useState('');
  const [countryCode, setCountryCode] = useState(() => detectDefaultCountryCode());
  const [phoneDigits, setPhoneDigits] = useState('');
  const [age, setAge] = useState('');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [emergencyCode, setEmergencyCode] = useState(() => detectDefaultCountryCode());
  const [emergencyDigits, setEmergencyDigits] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const phoneCheck = phoneDigits.length === 0 ? { valid: true } : validatePhone(phoneDigits, countryCode);
  const emergencyCheck = emergencyDigits.length === 0 ? { valid: true } : validatePhone(emergencyDigits, emergencyCode);
  const ageCheck = validateAge(age);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (username.trim()) {
      const uCheck = validateUsername(username);
      if (!uCheck.valid) {
        setError(uCheck.error || 'Invalid username.');
        return;
      }
    }
    if (!phoneCheck.valid) {
      setError('error' in phoneCheck ? phoneCheck.error || 'Please enter a valid mobile number.' : 'Invalid phone.');
      return;
    }
    if (!emergencyCheck.valid) {
      const emMsg = 'error' in emergencyCheck ? emergencyCheck.error : undefined;
      setError(`Emergency contact: ${emMsg || 'Please enter a valid mobile number.'}`);
      return;
    }
    if (!ageCheck.valid) {
      setError(ageCheck.error || `Age must be between 0 and ${MAX_USER_AGE}.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    const fullPhone = phoneDigits ? `${countryCode}${phoneDigits}` : '';
    const fullEmergency = emergencyDigits ? `${emergencyCode}${emergencyDigits}` : '';
    try {
      const res = await apiFetch<{ user: AppUser }>('/api/auth/onboard', {
        method: 'POST',
        body: JSON.stringify({
          name,
          username: username.trim() || undefined,
          countryCode,
          phone: fullPhone,
          age,
          bloodGroup,
          emergencyCountryCode: emergencyCode,
          emergencyContact: fullEmergency,
          preferredLanguage: language,
        }),
      });
      onComplete(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F4F8F8] flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-4">
          <BrandLogo sizeClass="h-9 w-9" showWordmark wordmarkClassName="text-base" />
        </div>
        <p className="text-xs font-semibold text-teal-700">{t.patientPortal}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{t.createAccount}</h1>
        <p className="mt-1 text-sm text-slate-600">{firebaseUser.email}</p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.fullName}</label>
              <input
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Username (starts with letter, unique)</label>
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. aarav_01"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <PhoneInput
              id="onboard-phone"
              name="phone"
              label={t.mobileNumber}
              countryCode={countryCode}
              onCountryCodeChange={setCountryCode}
              digits={phoneDigits}
              onDigitsChange={setPhoneDigits}
            />
          </div>

          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.age} (max {MAX_USER_AGE})</label>
                <input
                  type="number"
                  min={0}
                  max={MAX_USER_AGE}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.bloodGroup}</label>
                <select
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                >
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <PhoneInput
              id="onboard-emergency"
              name="emergencyContact"
              label={t.emergencyContact}
              countryCode={emergencyCode}
              onCountryCodeChange={setEmergencyCode}
              digits={emergencyDigits}
              onDigitsChange={setEmergencyDigits}
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t.signOut}
            </button>
            <button
              type="submit"
              disabled={submitting || !phoneCheck.valid || !emergencyCheck.valid || !ageCheck.valid}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving…' : 'Enter MediBridge'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
